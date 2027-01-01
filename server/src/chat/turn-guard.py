"""Run the client of a Shipwright step so that nothing it starts outlives it (turn-runner.ts).

Usage: python -I turn-guard.py <server pid> <program> [arguments...]. Standard input and output are the program's own.

Windows: this process and everything started below it are one job object; ending the job, also when this process is
killed (the server died: Node ends its direct children), ends them all. POSIX: this process leads a process group and
on Linux adopts orphans; after the program ends, on SIGTERM and when the server is gone, the whole tree is killed.
"""
import os

PARENT = os.getppid()  # read before anything else: a server that dies during the imports is still noticed

import ctypes
import signal
import subprocess
import sys
import time

NOT_EMPTY = 113  # processes are left that could not be ended (chat-process.ts GUARD_NOT_EMPTY)


def windows_job():
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64), ("flags", wintypes.DWORD),
                    ("min_set", ctypes.c_size_t), ("max_set", ctypes.c_size_t), ("processes", wintypes.DWORD),
                    ("affinity", ctypes.c_size_t), ("priority", wintypes.DWORD), ("scheduling", wintypes.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("basic", Basic), ("io", ctypes.c_uint64 * 6), ("process_memory", ctypes.c_size_t),
                    ("job_memory", ctypes.c_size_t), ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
    job = kernel.CreateJobObjectW(None, None)
    limits = Extended()
    limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not (job and kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits))
            and kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess())):
        raise OSError(ctypes.get_last_error(), "no job object for the step")
    return lambda code: kernel.TerminateJobObject(job, code)


def descendants():
    """The process ids below this one that still run, from /proc; empty where there is none."""
    parents = {}
    try:
        for name in os.listdir("/proc"):
            if name.isdigit():
                try:
                    with open(f"/proc/{name}/stat", "rb") as stat:
                        state, parent = stat.read().rsplit(b")", 1)[1].split()[:2]
                    # A zombie whose other threads run is a running process.
                    if state != b"Z" or len(os.listdir(f"/proc/{name}/task")) > 1:
                        parents[int(name)] = int(parent)
                except (OSError, ValueError, IndexError):
                    pass
    except OSError:
        return []
    found, grown = {os.getpid()}, True
    while grown:
        grown = False
        for pid, parent in parents.items():
            if parent in found and pid not in found:
                found.add(pid)
                grown = True
    return [pid for pid in found if pid != os.getpid()]


def kill_descendants():
    """Again until none is left (one may start another while it is killed); bounded for one that cannot be killed.
    True when none is left."""
    end = time.monotonic() + 10
    while (left := descendants()) and time.monotonic() < end:
        for pid in left:
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass
        time.sleep(0.02)
    return not left


def kill_tree():
    signal.signal(signal.SIGTERM, signal.SIG_IGN)  # asked again while at it
    empty = kill_descendants()
    if sys.platform.startswith("linux"):
        os._exit(1 if empty else NOT_EMPTY)  # every process of the group is below this one
    os.killpg(os.getpgrp(), signal.SIGKILL)  # ends this process too


def main(server, command):
    end_job = None
    if os.name == "nt":
        end_job = windows_job()
    else:
        if os.getpgrp() != os.getpid():
            os.setpgrp()
        if sys.platform.startswith("linux"):
            ctypes.CDLL(None).prctl(36, 1, 0, 0, 0)  # PR_SET_CHILD_SUBREAPER: orphans stay below this process
        signal.signal(signal.SIGTERM, lambda *_: kill_tree())
        if PARENT != server:
            sys.exit("turn-guard: the server is already gone")
    child = subprocess.Popen(command, stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr)
    while (code := child.poll()) is None:
        if end_job is None and os.getppid() != PARENT:
            kill_tree()
        time.sleep(0.2)
    if end_job is not None:
        end_job(code & 0xFFFFFFFF)  # ends this process too, with the client's exit code
    if not kill_descendants():
        return NOT_EMPTY
    if end_job is None and not sys.platform.startswith("linux"):
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        os.killpg(os.getpgrp(), signal.SIGTERM)
    return code if code >= 0 else 1


if __name__ == "__main__":
    sys.exit(main(int(sys.argv[1]), sys.argv[2:]))
