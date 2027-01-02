# Leadwright setup and field guide

[Command Center user guide](guide.md)

Open **Settings > Leadwright > Go to setup** from the Command Center host or
from that host's Tailscale HTTPS address. When the organisation is ready,
**Open Org** takes you to its chart or to **Create assistant**.

For remote setup, sign in to Tailscale on your device with the account that owns
the untagged Command Center host. Use the private [Tailscale Serve HTTPS address](https://tailscale.com/docs/features/tailscale-serve)
already configured for Command Center. Command Center must trust that browser
origin and its backend must listen on loopback. Public Funnel, shared devices
signed in as a different user, tagged clients without an identity, direct
network bindings, and other reverse proxies cannot authorize setup. If setup
is unavailable on your connection, open Command Center directly on the host
and use **Check again**.

Every folder you enter is an absolute path on the Command Center host, even
when you use a phone or another computer. The browser does not upload or browse
folders on your device through these fields.

The Command Center's embedded terminal and ordinary pages use the existing
HTTPS connection. Opening an external terminal, following a path on the host,
or opening a separate project Preview still depends on the host or that
project's own network configuration. Serve for Command Center does not publish
development servers on other ports. The remote file tree hides Git-ignored
entries by default; its existing explicit opt-in still applies. Keep tailnet
access to Command Center limited to trusted operators. The owner check covers
Leadwright setup and folder additions; other routes retain their existing
access rules.

Standard production deployment prepares Leadwright from verified Git snapshots
when the official Leadwright and Shipwright Skill Check checkouts are beside
Command Center. Each production startup fetches the verified Leadwright
origin's current main branch, prints its exact commit and prepares that
snapshot. It leaves the sibling working files, local branch and tracking
reference alone. Skill Check retains its existing snapshot selection.
If the fetch or runtime preparation fails, startup stops before restarting the server. The previous installation receipt is preserved. Check the reported error (including network connectivity and GitHub access for a failed fetch), then run the startup again. An
installation without the optional recognised sibling checkouts can still
start Command Center without a prepared Leadwright runtime.
The server discovers the prepared runtime from its deployment
receipt. For a custom installation, the optional server setting
`SHIPWRIGHT_LEADWRIGHT_CHECKOUT` takes precedence and points to a compatible,
built Leadwright checkout and skips the automatic fetch. If Settings reports **Leadwright installation
unavailable**, address the installation finding before starting organisation
setup. See the [Leadwright setup guide](https://github.com/svenroth-ai/leadwright/blob/main/docs/leadwright-setup.md)
for host prerequisites and configuration.

## Organisation storage

A fresh installation stores Leadwright data in `~/.leadwright` on the host.
An existing installation in `~/.claude/leads` continues to use that folder
until it is deliberately migrated. Explicit custom storage settings retain
their existing location when specified as fully qualified absolute paths. Relative paths are refused because the server and CLI may start in different working directories. WebUI and the Leadwright daemon must use the same
folder and a compatible runtime.

To move an existing organisation, first update both products, finish active
work and stop WebUI and the Leadwright daemon. Follow the offline migration
and verification instructions in the Leadwright setup guide linked above.
The migration is managed by Leadwright, including backup and rollback. Do
not rename the folders manually. If a migration is interrupted or both
standard folders exist, resolve the migration before starting either product.
The production launcher checks storage before replacing a running WebUI.
The credentials remain outside the organisation folder.

## Set up the organisation

| Field | What to enter |
| --- | --- |
| **Cloud folder protection** | Choose **Protect cloud folders** if the computer has folders Leadwright should protect. Enter each top-level sync folder, one full path per line, such as `C:/Users/Sam/OneDrive`. Choose **Local only** when there are no synced folders to protect. |
| **Additional skill folders** | Enter full paths to skill search folders, one per line, such as `C:/Skills`. Leave this blank if you are starting with a watcher. If setup reports that watcher support is missing, update Leadwright or supply an existing skill folder to set up other assistants. |
| **Projects eligible for observation** | Choose registered projects, enter existing local project folders such as `C:/Projects/Studio`, or use both. A manual path works without registering the project in Command Center. This list makes projects eligible. You still grant folder and observation access to each assistant separately. |

To extend the lists later, open **Settings > Leadwright > Add skill and project
folders** over either of the same connections. Enter **Additional skill search folders**
or choose registered and manually entered project folders. Each assistant uses
one active skill. Switch it in the assistant's **Skill** setting in Org. If
Leadwright is running, restart it from Org to load the added folders.

### How setup handles credentials

The wizard creates the private credential folder and its files on the Command
Center host. On a standard Windows installation, that folder is
`%USERPROFILE%\.leadwright-secrets`, beside the `.claude` folder. The wizard uses
the host's folders even when you open it from a phone. Leave the credential
folder out of the setup fields and let the wizard create it.

If an older installation reported `secrets-dir` with the standard layout, open
**Settings > Leadwright > Go to setup** after the host has been updated and
redeployed. In Org, select **Check again**. If setup is still needed, submit
**Set up Leadwright** again. If Settings shows a blocked status, select
**Check again** there first.

- **Credential location refused.** Ask the host administrator to check where
  Leadwright stores its credentials and which folders overlap it. Keep
  credentials outside the organisation, Claude Code, synced folders and any
  folder an assistant may read or write.
- **A credential folder already exists.** Ask the host administrator to identify
  the organisation that owns it. If it belongs to this organisation, restore
  its matching configuration from a trusted backup and use **Check again**.
- **Setup was interrupted.** Use **Check again** first. If setup is ready, you
  can continue. If setup is still needed, try once more. If the folder conflict
  persists, leave the folder in place for the host administrator to review.

Keep credential files private. Never delete, share or overwrite them to get
past a setup error.

## Approve Claude Code folder trust

Org shows a folder trust check before a Claude Code run. You can set up Leadwright and create assistants first. Existing approval of an assistant's work folder still counts.

Choose **Show setup instructions** in Org and copy the folder path. On the computer running Command Center, open a terminal in that folder and run `claude`. Review the folder Claude Code presents and approve it if you recognise it. Approving the shared leads folder covers all assistant work folders inside it, including future ones. You can instead approve individual assistant work folders. Use the same Claude Code profile as Command Center. Return to Org and select **Check again**.

## Organization and assistant sections

Use Team to switch between the chart and list. A chart card shows measured current activity, and Manage opens the daemon controls. Activity displays the team's recent audit records directly, with Today, Last night and All activity choices. Filters narrow by assistant, event or date. Open a row for the recorded details, or Last night report for the overnight inventory.

On an assistant, Overview highlights a waiting decision or an active assigned Board task first. Review an output to see the complete item before deciding. Current tasks list tasks actually claimed by or explicitly assigned to that assistant, and link to their original Board detail. The assistant's purpose, recent conversations, pending learnings and confirmed personal learnings are available below. A failed read offers retry. Select Activity history to open the dedicated timeline of recorded events, grouped by date. Switch to Messages or Outputs to see the corresponding records, and open Details for the original event. Back to assistant returns to your previous view. Saved setup guidance is optional; suggestions associated with settings already configured can be expanded or dismissed without implying a missing requirement.

Process shows the recorded steps, next owner and review details. Use Version history to inspect an earlier version and Configure process to change the planned steps or required reviews. Learning groups multiple outstanding proposals by their verified saved review topic or proposed destination. Open a group and select a proposal for individual review. A single proposal can be reviewed directly. Inbox groups outstanding learning and decision proposals by assistant, with the same individual review and approval actions. Select a title or use the previous and next arrows. Open Source and details to inspect evidence and priority. Choose Change to edit the destination, or Edit to change wording. Reject with your own feedback or a suggested reason. Shared settings > Decisions shows the decision history. Confirmed personal learnings, including reviewed learnings not yet incorporated into the active skill, are listed in the skill improvement detail. The archive shows incorporated learnings separately. Observation holds learning focus, allowed sessions and projects, recovery and status.

Settings and Shared settings use the same grouped navigation as Command Center Settings. On a phone, the header back arrow returns from a detail to its settings list. Open Skill details for advanced skill controls, or View skill from Overview. Shared settings offers the profile, working practices, decisions and the organization's readable files. All existing editor and review safeguards apply.

## Add a shared profile (optional)

After setup, choose **Set up shared profile (optional)**. Later, open **Org >
Shared settings > Shared profile > Edit shared profile**. Add only the background
and preferences every assistant should know. Assistants read the profile
from their next session. It grants no permissions and imports no personal files.

The editor creates `sharedprofile.md` on the first save if it is missing. An existing `principal.md` remains valid and is migrated on an explicit save. Both names are never combined or overwritten; if both exist, resolve the duplicate before saving.
Write in plain language, or use the optional Markdown buttons for headings, bold
text and lists. **Preview** shows how the text reads, and **Compare changes**
shows what you edited. Saving or creating the profile closes the editor once
confirmed. The existing document viewer stays read-only. Approved learnings are
shown separately and kept exactly as recorded. If the profile changes
before you save, the editor keeps your draft so you can review it before
loading the current profile.

## Shared working practices

Open **Org > Shared settings > Working practices > Edit working practices** to edit
`conventions.md`. Use this for review routines, handovers and other working
practices. The shared profile is for personal preferences and background.
Both apply in the next assistant session and grant no new permissions.

Confirmed learning decisions are recorded immediately and reconciled to the
assistant or shared profile without requiring the daemon. Opening the assistant page automatically checks for missed confirmations once.
If that fails, use **Retry recovery**. Existing
removed learnings remain removed. The Decisions viewer shows short stable
D labels in chronological order and keeps the full original references
available.

## Edit the learning focus

Open **Learning > Observation > Learning focus** on an assistant. Set a priority for learning from authorized work, or define a detailed focus with its learning objective, what to notice, what to leave out and when to generalize. Include genuine context-specific exceptions. **Help me refine** opens the assistant’s normal conversation; the guided questions also consider its current role and active skill. Review and edit all suggested fields before you choose **Save focus**. The previous focus remains until you save. A focus stays with the assistant across skill or stage changes and never changes its job or permissions. Existing simple priorities remain supported.

**Help me refine** opens the regular conversation with this assistant with its usual budget, available models and permission choices. Send your question, discuss the focus, and choose **Use reply as focus** when the reply is ready. Edit the proposal and save explicitly. You can return to the conversation without saving the focus. **Use guided questions** is also available: up to three answers, an estimated cap of USD 0.50 per explicit request outside the assistant budget. You can always edit manually. Update Leadwright if the focus command is unavailable.

## Save multiple observation sessions

Choose up to 32 sessions per client. Each assistant has independent access and start boundaries. Wait while Leadwright checks the selection. If validation fails, the selection stays in the form for correction and retry. If creation cannot be confirmed, check the Org page before submitting again.

## Start with a watcher

Use **Refresh sessions** in the watcher’s Sources step or in an existing assistant’s observation editor to fetch the latest list with the same folder permissions. Your selections stay in place. The list only covers allowed folders. A title can be unavailable if the session moved to a different project or its current folder could not be verified.

After setup, open **Org** from the sidebar, **More** on mobile, or the command palette. Select **Create assistant** or **New assistant**, then **Create a watcher**.

1. **Access.** Allow the folders the watcher may read. Give separate approval for any protected folder it needs.
2. **Sources.** Search recent sessions by title, project or full session ID, or filter by Claude Code or Codex. When a title is unavailable, use the project, date and short session ID to identify it. Confirm each whole-project choice. It includes future sessions and can replace individual selections for that client. Choosing a source never grants folder access.
3. **Settings.** Choose **Learn from me**, **Follow the work**, or both for each client. Use **Learning focus** or **Define a detailed focus** to describe what the watcher should learn, the boundaries and which observations transfer to other work.

Name the watcher, choose its reporting line and set its weekly budget. Expand **Folder identifier** if you need to change the identifier generated from its name. If Leadwright is stopped, you may opt to start it after saving. A running daemon picks up the watcher automatically. It checks for new observations about every ten minutes and schedules a watcher review every fifteen minutes, subject to its budget.

The watcher starts in **Watches** and has a built-in skill. Its learnings can inform a skill you create later. You can change this same assistant’s skill or stage from its settings without creating another assistant.


### Observe a past session

Choose **Sessions**, then use **Load older sessions** or open **Older sessions
and start times**. To check a session that moved from another folder, enter
its full ID and choose one project already allowed for the assistant. If
**Find session by ID** has no result or cannot show its title, use **Check
older sessions** to carry the ID into this search, then choose the project. The
result shows the permitted project's dates and a short identifier. You can
set your own label to recognize the session later. Select up to 32 sessions
per client.

Apply **From now**, **From a date and time**, or **All available history** to
the selected sessions with **Use for selected sessions** before saving. Use
**Individual start times and labels** to override
one selection. Custom dates use the browser's local time zone. **From now**
starts after confirmation. Earlier selections keep their existing window
until you set a start.

Save the watcher or the assistant's observation access. The host works through
older activity in batches, and review follows the assistant's usual schedule
and budget. See **Observation sources** on the assistant page for progress.
Observation stays inside the approved project. Some sessions are only
partially readable, particularly when assistant outcomes could include
context from a different folder. Withdrawing access also withdraws its
original evidence.

## Start with a new or existing skill

Choose **Create a new skill** to describe one concrete job. Claude asks about decisions that affect the result. Try “Compare product promises with development decisions and draft a question about any contradiction.” There is one shared draft per organisation. Reopen **Create a new skill** to continue after closing the wizard. **Start over** clears the conversation after confirmation. It keeps any saved skill.

Each send uses a USD 0.50 estimate limit plus another USD 0.50 for the prompt review when a plan is ready. No assistant budget exists yet. Review the proposed capabilities and examples. Expand **Prompt review** for findings and suggested edits. Ask for revisions before saving. The report is advice and does not grant permissions or apply edits. **Save and check skill** saves a separate skill and runs the normal skill check. You can then finish assistant setup.

**Use an existing skill** lets you proceed without authoring. **Create a new skill from these instructions** uses the selected instructions as a reference. Review the new skill independently. Supported dependencies are preserved locally. Permissions are not copied.

For changes from learnings, the suggestion and review each reserve up to USD 0.50 from the assistant budget. Preparing a revision for the same learning incorporates the previous review if the source is unchanged. Update Leadwright if audited activation is unavailable.

## Choose what an assistant can do

- **Purpose, skill and skill check.** Create or choose a skill, and run the skill check in the wizard.
- **Wakes, output and stage.** Choose a schedule or a listed event and name what
  the assistant hands on. **Watches** observes its chosen sources. **Proposes**
  submits work for approval. **Acts** can act within its granted permissions
  and budget. Set **Approved by** to the operator or the assistant it reports
  to when the stage offers that field.
- **Name, ID and place.** Name the assistant, choose its lowercase folder ID,
  and place it directly under you or under another assistant in the chart.
- **Allowed read folders and May write.** Grant one or more exact external read
  folders by registered project or full path. An empty list grants no external
  read folders. Confirm a protected folder explicitly for that assistant. For
  observation, approve the exact synced project or worktree. An assistant in
  **Acts** can observe approved synced sources while direct reads of their files
  stay blocked. Set external write folders separately, one full path per line.
- **Observation access.** Choose **None**, **Only selected sessions**, or
  **Entire selected projects, including future sessions**, separately for
  Claude Code and Codex. Source selection uses the assistant's folder
  permissions. Remove a source or folder grant from the assistant's settings
  to revoke that access.
- **Weekly budget in USD.** Leave it blank for no cap, enter `0` to stop starts
  and resumes, or enter a positive amount and select specific model versions
  with verified prices for both work and learning. One rolling seven-day budget
  covers both using API list-price equivalents for admission. Costs can continue
  during a running session.
- **Assistant model** applies to work and chat. An explicit conversation choice
  takes precedence. Otherwise the assistant preference, the WebUI default, and
  the native Claude default apply in that order. **Learning model** can inherit
  the default in Settings > Leadwright, use the assistant model, or use a specific
  model. The default learning preference follows the assistant model when unset.
  Existing assistants keep their previous behaviour until their model preferences
  are explicitly changed. A positive budget requires individually verified prices.

## Run Leadwright and review its output

The organisation shares one background Leadwright process. If it is stopped,
**Start Leadwright after saving** is an explicit choice in the assistant wizard.
A running daemon picks up a saved assistant automatically and survives a
Command Center restart. Use **Start Leadwright** or **Stop Leadwright** in Org.
Stopping pauses automatic work for every assistant in the organisation. Use
**Check again** when the status cannot be confirmed.

**Mark as reviewed** appears while learnings await review and records that
you reviewed them. Current learning rows show their date and review status;
open **Source details** for the original record, confirmation and priority.
Edit skill guidance through the checked skill editor. **Record review request** in
the Inbox logs a plugin review request. You can inspect its observation evidence
in the same Inbox entry. Implementing a plugin change needs separate approval.

For a decision or learning proposal, open the source line to check the
evidence and quotes. Use **Edit** to revise the wording. A learning's existing
scope and priority stay visible. **Save draft** keeps the wording in the current
tab until you reload or close it. **Save and approve** sends the visible wording
for approval. If the assistant changes the proposal, review the new version
before deciding. Back on an assistant page returns to Org or Inbox.

### Reporting lines and output decisions

In the assistant's **Settings**, use **Reports to** to choose who it reports to. Choose **You** to move it to the top level. A move keeps the assistant and its history. Output approval returns to you, and the previous approver's trust and open recommendations end. Set **Approved by** separately if you want the new direct superior to review outputs.

An approver on **Proposes** can recommend approving or rejecting an output. The Inbox shows the direction and reason. **Reject output** asks you to confirm a final rejection. **Dismiss recommendation** keeps the original output open. Existing approval trust covers approvals. Use **Trust …'s rejections** separately to allow a direct approver on **Acts** to reject without asking. A **Watches** assistant cannot review outputs.

Update WebUI first so it can read the new Inbox entries. Then update Leadwright before using rejection recommendations or the separate trust control. An older Leadwright lets the configured approver reject directly.

## Read the API estimate

The assistant card estimates usage in USD at API list prices. Your invoice depends on your plan. Current Leadwright windows count available subagent transcripts. Older reports may omit them. Calls without a known rate use the highest configured rate for each token class and are flagged on the card.

## Read the skill overview

On the assistant page, **Its job** shows the assigned skill’s purpose and
capabilities. Expand **Examples and limits** for more detail when available.
Derived intent is awaiting confirmation. The overview only reports whether an
approved baseline is on file. Use **Check against baseline** to verify the approved requirements. That action may
run the skill’s tests.

## Review optional skill improvements

Adding or switching a skill always runs the technical check, including any
tests shipped with that skill. Read the purpose first and expand the examples
and limits as needed. The source label tells you whether Leadwright inferred
the intent or found a confirmed description. Choose **Use skill as is** to
keep the checked skill. After saving, **Explore skill improvements** opens a
read-only preview in the assistant's page.

Claude assesses each visible unreviewed personal learning within that
assistant’s budget. Leadwright reuses saved results when possible. If the
assessment is unavailable or blocked by budget, basic suggestions may still
be shown. You can always review the learning yourself. **Mark as reviewed**
records your review and does not apply code or change the skill.

For a generated output check, read what changes, who is affected and how it
was verified. Expand **Inspect code and tests** to see the code and the
expected accept and refuse cases. Choose **Review output check** and explicitly
confirm to enable it. The check applies to submissions through Leadwright.
Suggestions that require clarification, configuration or external work are
advisory and can be dismissed.

Personal guidance stays with that assistant. To consider a shared output
check, choose **Preview shared option** and review the names in the separate
confirmation. Output checks cover submissions made through Leadwright. For
example, a 120-word check can refuse a longer submitted output. It has no
effect on exports outside that submission path. **Active improvements** lists
what is in effect. Select **Undo** and review the affected assistants before
confirming. If a change is stale or the result is unconfirmed, check current
improvements and read a fresh preview.

The advanced model task remains a separate board draft for a skill with one
owner. Starting that draft can use model credit and edit the original. It
leaves edits uncommitted. Use the scoped preview for shared improvements.


## Improve a skill from a learning

Choose **Improve skill** next to a personal learning to edit its original
skill in place. Review the learning and the cost before choosing **Create
suggestion**. Preparation and prompt review can use up to USD 1 estimated
from the assistant's budget. A new suggestion replaces the previous draft.
To keep the original skill, use the reusable-version option below.

The suggestion describes what the assistant will do differently and whether
the skill uses code for the step or updates its instructions. Choose
**More details** for examples, checks and a comparison of the instructions.
For a coded step, choose **View code** inside those details.

Check who uses the skill. Choose **Use this change**, then **Update skill**
to apply it for everyone using the same skill in new sessions. This grants
no extra access. On the assistant page, **Skill changes** shows the latest
change and any draft. Choose **Undo last change** and confirm to restore the
previous version if it is still available.

### What the suggestion uses

Claude reviews the chosen learning, skill instructions and relevant skill
files. Only use material appropriate for model review. Generating a
suggestion is separate from reviewing a learning or enabling an output check.

## Review several confirmed learnings together

In **Improve from confirmed learnings**, select personal approval
decisions whose evidence is still available. Inspect the affected assistants,
the linked example for each decision, the earlier step tests and the audit.
Reading candidates is free. Preparing and auditing use up to USD 1 estimated
under the assistant's budget. An unresolved issue prevents activation. Use the
separate output-check flow for completed submissions.

Choose **Guidance in Leadwright sessions** when the original skill should stay
assigned. Leadwright applies the reviewed rules in managed sessions and offers
targeted removal if evidence disappears. The skill file itself stays as it is.

Choose **Create and assign a reusable skill version** to review an exact
before-and-after of the skill. Confirmation publishes a separate audited skill
and assigns it to the reviewed assistant or the explicitly listed shared
assignees. It retains the existing supported step files and tests. It never
rewrites a shared original. Prepare a version from a standalone skill with
supported managed dependencies. Resolve active managed-only guidance or
submission checks first so a switch cannot silently drop them.

Leadwright checks the version and supporting evidence at managed launch and
step execution. If a source is withdrawn, a verified dependent version cannot
start a new managed session. Use **Restore previous skill** to confirm the
previous usable version and reassign its approved audience. Existing sessions
retain material they already received. Leadwright cannot recall an external
copy. Original learnings and individual approval history remain available.

## Observe work and review messages

Session pickers show native client titles when the selected scope permits them.
An existing session label you set for an assistant takes precedence. When a
title is unavailable, use the project, client, date if available, and short ID
to identify the session. The picker does not use conversation excerpts as names.

Open an assistant and choose **Manage observation access**. For each client,
select individual sessions or a project. Choose either or both options.

* **Learn from me** uses your instructions and corrections. This is the
  default for existing observation sources.
* **Follow the work** tracks what the agent reports. An agent's report
  can inform a review even when you say nothing. It does not establish a
  personal preference.

### Choose who can talk to whom

On the assistant page, open **Communication > Manage communication**.
With **Allow messages** on, select who this assistant may contact first and save.
The selection applies across sessions. By default no one is selected. An
assistant can receive messages from authorised senders and, if its stage
allows, reply. To stop incoming and outgoing messages, turn the switch off
and save. Turning it back on keeps your contacts. Review any old pending
requests again as new proposals before sending them.

A recipient can reply once to each message in that conversation. Starting a separate conversation
in the opposite direction requires its own permission. Each assistant still
follows its own stage and access rules.

* **Watches** observes without sending or replying.
* **Proposes** shows you the recipient and message. Approve the exact proposal
  in the assistant conversation or in the Inbox. If you change the assignment,
  review the new proposal before it goes out.
* **Acts** sends within the selected permissions. Long exchanges can still
  require your review.

Open **Waiting for you** on the assistant page to review a pending message.
Check the recipient and wording before choosing **Send message**. Choose
**Decline** to stop it or **Discuss** to return to the conversation when
available. See sent and received messages under **Doing now**. Observing a project
or session does not give permission to send messages.


## Review observation progress and create a skill

On the assistant page, **Observation sources** shows each client's scan status
and historical progress. **Show details** separates the last scan from the
last reviewed batch. It also shows which selected historical sessions are
caught up, incomplete or unavailable. The status refreshes after access changes.
A running daemon can still have a failed scheduled start.
If the assistant needs folder trust, open Claude Code on the host in that
assistant's own work folder and confirm the known folder. Leadwright retries
through its ordinary schedule and budget checks.

If a Codex session continued in a different local folder, open **Observation
access > Recover a Codex session**. Choose a saved individual session with
**Learn from me** enabled and select **Check this session**. Confirm any exact
additional working folders you want it to learn from. This allows eligible
human messages in those folders for the selected session only. It grants no
file access and includes no assistant replies. Remove and confirm a folder
to withdraw access. The original project must remain authorised.

Use **Review from the beginning** to request a fresh review of eligible
messages in that session. Existing learnings and other sources stay in place.
The usual daemon schedule, budget and approvals apply. **Observation sources**
shows scan coverage and the number of inputs re-reviewed separately.

Under **What it learned**, choose **Create a skill from learnings** to start with all
confirmed personal learnings. Exclude unwanted lines. Continue checks evidence locally.
Resolve unavailable sources or explicitly exclude them. Claude reviews the selected
learnings in its skill conversation. Review the capability, source lines, exceptions
and conflicts before saving.
Excluding a theme returns to selection. Start over to use that selection. Claude uses the
selected rules and learning focus to propose a skill. The conversation uses your ordinary Claude Code session. Leadwright checks the selected evidence and applies its configured review and audit budget when you request a draft review. Save the separate skill, then check and
explicitly use it on the same assistant. Stage, access, reporting and learnings
stay with that assistant. Review later changes with **Improve skill**.


## Work in the skill conversation

Creating a skill, improving an existing one, and creating from learnings all open the
same Claude Code chat used for tasks. Choose a model and permission mode in the
message area. Discuss the job, ask follow-up questions and request public
research naturally. Claude uses the normal tool and permission prompts. Use the
chat for refining the skill's purpose, capabilities and examples.

When you are satisfied, ask Claude to prepare the skill draft. Open **Skill overview**
and choose **Prepare skill**. Leadwright validates the draft and the selected
learning coverage, tests its automatic checks and runs its prompt review. The overview shows the current preparation phase, including on a phone. You may leave and return to the same draft; if preparation was interrupted, check the saved draft before trying again. A repeated preparation can reuse the completed review only after verifying that the draft, its inputs and checks still match. If the draft needs changes, continue
the conversation, ask Claude to update it, and review again. A review is required
before saving. If an automatic check in the draft cannot be validated, **Ask Claude to fix it** adds an editable repair request to the conversation. Send the request when ready and review the updated draft. Saving a separate skill and using it on an assistant remain
explicit decisions. The original skill stays available.

You can leave while Claude works and reopen the same conversation. Reconnecting
does not send the previous message again. Unsent text stays in the same browser
tab and selection. **Stop** interrupts a turn. **Start over** clears the current
conversation after confirmation and keeps any saved skill. Earlier creator
drafts remain available when you open the new conversation.

The first time Claude runs in the authoring workspace, the host may need its
Leadwright workspace parent trusted in Claude Code. The application shows the
folder and offers a retry. Confirm trust on the host once if you expect to use
that working folder.

Browse local Claude skills and select the reference files you want to use,
or select an approved local skill reference. Leadwright stages that material
in the authoring workspace and adds an editable request to the message field.
Send it to Claude when ready. Follow the usual Claude permission prompts for
tools and public research. The optional Skill overview shows the developing
purpose, capabilities and questions, then the reviewed draft, source coverage,
public source links and prompt review. Public source links are supplied for your
review. On phones, open **Skill overview** to inspect and save.

## Safely change an existing skill

Choose **Use skill as is** to keep the original. **Create a new skill from
these instructions** lets Claude draft a new skill from `SKILL.md`. Supported scripts,
configuration and references carry forward locally. Unsupported dependencies block publication.

For existing intent analysis, choose **Analyse the existing skill’s intent**
during setup when one assistant owns the skill, or open that assistant's
**Advanced model task**. Leadwright saves a private copy of the skill folder
before creating the Board draft. The result shows where it is on the host.
Starting the draft can use model credit and edit the original.

To recover, copy the saved files to a separate private local folder and
compare them with the current skill. Replace only the files you decide to
restore. Later edits are not in the copy. An interrupted or unsafe backup
stops draft creation. Keep the backup private and outside Git and cloud sync.

For manual changes, open **Edit SKILL.md** on the assistant page and review the
differences. Leadwright keeps the previous instructions in a private
`.env.leadwright-skill-backup-…` folder next to the skill. The editor and save
result show the location. For a skill in Git, that folder must already be
ignored and untracked. Leadwright leaves the draft available if it cannot
create the backup.

To restore the previous instructions, close the editor and choose **Skill
backup > Restore previous instructions**. Review who uses the skill before
confirming. The restore requires the file and its users to match the reviewed
backup. It only replaces `SKILL.md`. This is separate from undoing an audited
skill version.

## Research and review a new or improved skill

Use the same conversation for a new skill or choose **Improve** for the current
assistant. Add your goal, constraints and exceptions. Before saving, review the
source decisions, capability mapping, instructions, examples, deterministic step
tests and prompt audit. Missing or unresolved selected-learning coverage blocks publication.
If the local evidence check temporarily fails, keep the selected learnings and
check again after the source is available. You can leave and reopen a saved
skill conversation. A changed approval or unavailable source must be resolved
before continuing.
The local file limit is 256 KiB of learnings. A request accepts up to 4096
source references. Oversized or unverifiable inputs fail without truncation.

The new-assistant wizard shows the conversation beside the live skill overview. On narrow screens, the status bar below the message field opens **Skill overview** as a sheet. Close it to return to the same conversation and unsent message. The overview groups purpose, expandable capabilities with their confirmed learning references, public sources and review findings. It keeps the save action in view while you scroll. Existing assistants use the same conversation full screen. The history scrolls above the composer. Use **Attach a skill reference** for an optional approved local file. When improving an existing skill, the overview compares exact capability wording where the original has a clear capability list. Otherwise compare the earlier and proposed instructions. Saving returns to setup or offers explicit activation for an existing assistant.

Ask for research in chat, for example “Create a UX designer. Research current UX
best practices and update the reference file.” Claude proposes the public subject.
Review it and explicitly confirm every public search before it starts. A separate Claude
request receives only the public topic and uses WebSearch and WebFetch.
A citation requires both a search result and a successful fetch. Review the
linked sources. The draft uses verified findings and saves a research note in
`references/`. Research, drafting and audit each have an estimated USD 0.50 cap
and use the assistant budget when selected. For background, include one file
as `skill-name/references/guide.md`. It is read for drafting only and rechecked
before saving and activation.

Open the external reference section and choose an authorized document or use
**Authorize one document**. Enter the full path to one existing UTF-8 Markdown
file outside skill roots. Confirm to store this single path in the managed
daemon configuration (`creatorReferenceFiles`). Files in sync roots also need
prior approval for the exact folder. Review the exact
target and appended citations, then approve separately. The document stays
local. A private backup beside it allows a separately previewed restore, even
after clearing chat. Changed versions require another review.

Compare the original and proposed skill. For an existing assistant, **Save and use skill** explicitly publishes the reviewed version and switches that assistant for future sessions. The original is retained as the backup. If publication succeeds but activation fails, reopen the same draft, check its saved version, and confirm **Use skill** to retry activation. A new assistant still continues through its setup and skill check. Use **Its job > Previous skill version** even after clearing the conversation.
Restore checks the original files and assistant revision. Markdown references,
config.json and verified local step files carry forward. Unsupported dependencies
block the change. Other
assistants, permissions and stages do not change.

See [Claude Code skills](https://code.claude.com/docs/en/skills) and the
[CLI tool restrictions](https://code.claude.com/docs/en/cli-reference).

The skill overview shows up to eight independently validated automated steps,
including retained steps from an existing skill. Open a step to inspect its
examples and code. Leadwright checks the complete set before it can be used.

After **Use skill** succeeds, confirmed personal learnings incorporated into
that exact skill version appear under **Archive** at the end of **What it
learned**. The archive is closed by default. Open an entry’s **Source details**
for its original decision and source record. Unselected,
unresolved or changed learnings stay available for future review. Preparing
or saving a skill alone does not archive learnings. Restoring a previous
version restores eligibility for learnings no longer incorporated.

## Follow work and reviews

Open the assistant's **Work & reviews**. **Current work** shows the recorded
output version, its reviews, the next decision and individual assignments,
including parallel work. Choose an earlier version to see its history.
An approval applies to the submitted version. If a file changes, submit a
new version and repeat any required checks. A reference records a label
without verifying file contents. Final decisions still use the Inbox.

In **Review rules**, choose the required reviewer, what it should check and
which outputs the rule covers. Reviewers need the appropriate communication
rights. The final approver is configured separately. Optional feedback can
still be requested during work.

Where supported, the **Process** view also lets you define an optional ordered
process. Choose **Edit process**, then **Add step** and select an assistant
and capability. Creation comes first and the configured final decision comes
last. You can reorder intermediate steps and restrict checks to specific file
extensions or result types. Save to activate the plan. Existing review rules
and communication permissions continue to apply. Actual process steps are
marked complete from recorded activity for the submitted version.

In **Its job**, shared skills are optional local read-only references. Choosing
a reference pins its current content. If it changes, review and explicitly
select the new version. The assistant's own skill and its permissions remain
independent. Skill creator process outlines are suggestions; actual work is
shown separately.

## Chat with an assistant

Open **Chat** or the chat icon on an assistant's page. Choose an existing
conversation or start a new one. A conversation is independent of a task
and can have an optional reusable product or work context. Select the
context before sending. Context references remain subject to the assistant's
existing read permissions. If the context or guidance changes, review and
select **Update guidance** before continuing. Earlier dialogue remains in the
conversation, and a new Claude session uses the current authorized guidance.

Manage contexts under **Org > Shared settings > Contexts** or choose **New context** in Chat. Give each context a name and background. Add or import up to 12 Markdown documents (16 KB each, 48 KB total) and optionally enter relative Markdown or text references. Assign the relevant assistants here or in each assistant’s **Settings > Contexts**. Assigned contexts are available in its task and wake sessions; chat uses the selected context. Contexts do not grant file or project access. Unavailable references are identified in the session. Each message is admitted
against the assistant's current budget and scope. The conversation can
resume after disconnect or restart. If a turn was interrupted, check its saved
state before resending. Stop does not discard the conversation.

Discussion alone cannot send an assignment. Use the assignment icon in Chat or open the conversation details,
choose **Assign work**, select the permitted recipient and review the exact
brief. The last eligible message fills the brief. You can select an earlier message or assistant reply and edit it before confirming. Proposes requires
the existing approval, and Acts uses the assistant's authorized communication
and work rules. Accepted work appears on the existing Board, using the linked visible task when one exists or a read-only assignment card. Work updates also appear directly in Chat. Review the same decision in the conversation or Inbox;
an approved, verified result can be viewed in the conversation's Smart Viewer.

When editing a learning proposal, choose the intended learning destination.
Personal guidance belongs with the assistant's skill, product-specific
guidance can be saved in an authorized context, and shared preferences
can be saved for all assistants. The final wording and destination are
confirmed together. If a product context was edited before a pending learning could be applied, open the learnings on the assistant page and explicitly confirm the current context. Personal skill preparation and activation remain explicit.

## Create an assistant in conversation

Start a fresh conversation through **Create a new skill** in Org > New assistant, or open **Chat > Assistants > Assistant Creator > New conversation**. Resume saved Creator conversations directly in Chat > Assistants > Assistant Creator.
Each new conversation has its own saved draft; choose a saved conversation
to resume. Existing skill creator drafts remain available. Discuss the
role, purpose, context and expected work with Claude. Review and edit the
suggested setup in Skill overview, save it, and continue in the existing
assistant wizard. Use **Save setup progress** to preserve the current form and resume it from the same creator conversation. On return, review the selected access and sources and repeat the skill check where applicable. The familiar skill check, permissions, observation
sources, budget and final creation controls remain in effect. Saving a
setup does not create an assistant or authorize work.


In Assistant Creator, choose an existing assistant to improve its skill or create a skill from its confirmed personal learnings. The same skill conversation is available from Chat and that assistant's page. Each new conversation has a separate saved draft, even for the same assistant; the selected skill and learning revisions remain bound to the conversation. Open earlier drafts by their listed links. The current skill remains active until you explicitly confirm Save and use skill (or Use skill for a previously saved version). If the audit cannot finish, return to the same draft and try Prepare skill again.

To review an assistant's current personal skill as a whole, open the skill overview and choose **Review whole skill**. Discuss the review in the existing Creator chat, where Claude explains the material findings, recommendation, open decisions and next action. Skill overview supplements that discussion with selection, sources and details. Saving the setup draft or a prepared skill does not activate an assistant. Select resolved recommendations, then send the prepared request in chat. Incomplete or outdated reviews cannot be used to prepare a skill. You can leave the review without changes. **Prepare skill** reviews the draft; **Save and use skill** is a separate explicit decision for the existing assistant. The previous version and its incorporated learning history remain available for rollback.

For an existing assistant's skill improvement, **Skill overview > Compare skill versions** is optional. Agree on two to eight approved or anonymised cases, including a required held-out challenge and at least one regular case. Define an exact answer or a rubric for your judgement, and why it matters. If a confirmed personal learning is linked, its identity and approval must remain current; write your own sanitised case rather than copying its source automatically. Freeze the set before comparison. Prepare the skill, then choose **Compare both versions**. The native evaluator uses the same cases and model, compares the instructions without giving Claude tools, and verifies declared automatic step examples separately. This is evidence for the selected cases only. Human judgements are anonymous until all required votes are recorded. The result shows gains, regressions, uncertainty, and version/model and timing details. If a comparison is linked to a draft, only an eligible, still-current result enables explicit saving and activation through the ordinary controls. Keep the current skill or refine the draft when the result is blocked or stale. You can leave and return while a comparison runs; no model call or activation is replayed automatically.

In **Learning > Confirmed learnings > Rules and sources**, choose **Comparison history** (under Skill improvements when present). Reopen previous comparisons, record a correction tied to the currently active skill version, or repeat the agreed checks against an accepted baseline. A repeat runs the current skill once with the same frozen cases, using the assistant’s rolling budget, and compares against the historical accepted answers. It does not change the skill. Use the existing previous-version/rollback controls to restore a version, and make any subsequent improvements through the ordinary Creator review flow.

In Chat, Recent lists conversations. Switch to Assistants to expand an assistant's existing conversations and choose New conversation explicitly. The conversation title and assistant name link to that assistant's profile. A profile chat entry reopens the only conversation when there is one, or lets you choose.

When the connected runtime advertises supported models and permission choices, select them in the chat composer. New chats, including Assistant Creator, use the WebUI model and permission settings first. If unset, the host checks the selected Claude profile (and the host model override). An explicit choice belongs to the individual conversation, including an empty draft.

In a native operator conversation, Ask, Accept edits, Auto and Plan run the normal Claude Code session with your configured tools, skills, plugins and MCP servers. Review the requested operation before granting permission. Even in Watches, interactive tools use your operator permissions. This does not change what the assistant may do independently. The assistant stage, team assignments, approvals and explicit skill activation remain separate. Discuss only and legacy Plan have no tools. Attachments are scoped to one conversation. A retry restores the same upload names. Confirmed turns retain their previews outside the temporary buffer of 20 recent uploads. If an unconfirmed file is missing, remove it and attach it again as a new message. A fresh session after interruption may require another upload. A budget-controlled assistant can offer only models with verified prices within its current policy. The choice is checked again for each turn, and a denied choice leaves your message in the composer for review. Older runtimes retain their existing assistant policy.

If a connection drops before confirmation, check the conversation first. Sending the unchanged message again reuses its ID, model and mode, even after a busy response. The selectors stay locked. Adding spaces or line breaks around the text does not create a new message. Editing the content starts a new turn when you send.

### Review learnings with an assistant

On an active assistant's Learning page, choose **Review with assistant**. Adjust the selection if needed, then send the prepared review request in the normal resumable assistant chat with its usual model, permission choices and budget. The assistant reviews relevance to its role, skill and learning focus, novelty, exceptions and related topics in the first reply. Open the summary and expand individual groups. Select individual recommendations or the proposed improvements in a group, edit replacement wording or dismissal reasons, and explicitly confirm. Deferred proposals cannot be confirmed through the summary. A large selection may need several smaller reviews. **Resume learning review** opens the saved review on any device. On the original browser, choose **Save review for all devices** to transfer an earlier local review without requesting another assistant reply. If storage is unavailable, the page explains this and retains the local draft. Already decided or changed proposals are omitted from the available recommendations; the remaining unchanged proposals retain their groups. Each selected proposal is rechecked against its exact current source before the existing decision command runs. If a proposal changed or a decision failed, subsequent items remain pending for review. Reopening the conversation does not replay decisions. Selections remain unconfirmed on the current device. Save edited recommendations for all devices before applying them; a changed proposal must be reviewed afresh.

### Separate learning and work timing

In an assistant’s Settings, open Schedule and output, then Observation and work schedules. Save an observation calendar and work calendars independently, including local time zones, multiple times, weekly days, monthly days or a weekday occurrence (for example the first Monday), and a month within each quarter. Short months use their last day for a numbered date. A fifth weekday occurrence is skipped when the month has fewer than five. Work entries require a brief and may name a current capability. When the assistant Watches, work entries are saved but inactive. Before explicit promotion to Proposes or Acts, review each saved work brief and its recurrence, times and zone. Promotion enables future matching work times under the ordinary access, budget and approval rules. Existing legacy timing remains until explicitly replaced; additional event triggers and delivery settings remain separately editable.

### Readiness and setup reminders

Open an assistant’s Overview to see current readiness issues. Operating status and current configuration have separate details for role and stage, daemon status, budget, timing, skill, folder access, observation status, focus, contexts and applicable work and review settings. Optional setup notes appear below actual issues; notes for configured settings are collapsed. An unavailable check is shown as such. Folder counts describe configured access, not access to every file. Optional setup reminders suggested in Assistant Creator can be selected and saved with the setup or saved separately on an existing assistant. The saved guidance links to the relevant settings and shows the current configuration where it can be checked. Review and dismiss the note yourself when it is resolved. Saving or dismissing them does not grant access, promote the assistant or activate a skill.

### Assign a Board task to an assistant

For a new ordinary Claude Board task, choose a known assistant’s domain and save to Backlog. The task is explicitly assigned to that assistant and appears in its current tasks. Work can start automatically when the assistant is active in Proposes or Acts, has permission and budget, and the runtime is available. Saving legacy or generic domain-only tasks does not opt them into automatic work. A deliberate domain change on an eligible, unstarted task assigns it to the new assistant. Manual launch, Codex and Shipwright 2.0 retain their existing paths.

For a running, explicitly assigned task, an updated title or material feedback is presented at the next guarded tool attempt, in the same session and under its existing access. The description remains the original launch brief. If the assistant finishes without another tool attempt, review its result before relying on the update or send a follow-up. No second task session starts merely to inject the change.

### Discuss and manage your organization

In **Chat > Assistants > Assistant Creator > New conversation**, choose **Manage assistants and teams**. Ask about the current organization, discuss a single change, or ask for a team plan. Save a suggested team plan explicitly; individual role setup uses the existing assistant or skill-creator flow and still requires its own confirmation. Open the same saved conversation to resume a plan on another device. A planned handoff does not grant communication or work permissions.

For changes to assistant settings, the chat presents an approval card containing the exact target, before and after values, and consequences. Approve or decline on the card. A typed reply does not approve a change. Changing the plan or the underlying setting invalidates an earlier approval; request a fresh preview. Review suggestions and settings links leave existing skills and assistant state unchanged. You can request role and reporting changes, approval and rejection trust, communication contacts, a read/write folder change using its exact path, context membership, observation and work schedules, a wake trigger or output name, assistant and learning models, weekly budget, status and read-only shared skill references. If a request has several changes, review them individually. Own-skill preparation, checks, content edits, version rollback and activation continue through their existing guarded workflows. Starting an actual run or accepting an output is an operational action, not a settings change. The organization discussion has no tool access.
