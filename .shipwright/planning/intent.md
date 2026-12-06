---
intent_version: 1
product: Shipwright Command Center
---

## Intent

- INT-01: The Command Center is the control center for your work with Shipwright and with your AI assistants (Leadwright). It is a local web app: every project, task and session on one board, so you can run many in parallel without giving up the terminal. [confirmed]
- INT-02: It gathers what needs you in one inbox, across all projects: questions an agent asked, reminders, findings to triage and proposals waiting for your answer. [confirmed]
- INT-03: It lets you work with a project's files next to the session: open documents, specs, evidence and mockups in a smart viewer, and edit Markdown. [confirmed]
- INT-04: It shows what Shipwright produces (intent, specs, evidence, campaigns, grade) in plain language. It works with the plugins or standalone. [confirmed]
- INT-05: For Leadwright it is where you set up, improve and steer your assistants. [confirmed]

## Non-goals

- NG-01: Not a replacement for the terminal: the real terminal stays embedded. [confirmed]
- NG-02: Not a hosted service: it runs on your machine, reachable only from it unless you open network access. [confirmed]
- NG-03: Not the factory: it does not plan, build or review code, it launches sessions and shows results. [confirmed]
- NG-04: Not the assistants' runtime: Leadwright's background service runs them, the Command Center manages and shows them. [confirmed]

## Capabilities

- CAP-01 Organise work: See every task of every project on one board, start, resume and relaunch sessions, and follow live what a session is doing. [confirmed]
- CAP-02 Decide: See agent questions and reminders in one inbox and triage findings in one list, jump to where you answer them, promote findings to work, approve what an assistant proposes. [confirmed]
- CAP-03 Work with files: Open and read a project's documents, specs and evidence next to the session, and edit Markdown files. [confirmed]
- CAP-04 Oversee: See how each project stands: grade, intent and proof, campaigns, per-run numbers and a preview of the running app. [confirmed]
- CAP-05 Start and adopt: Begin a new project, bring an existing one under Shipwright, or grade one. [confirmed]
- CAP-06 Adapt: Add your own actions and stack profiles without changing the app. [confirmed]
- CAP-07 Assistants: Set up new assistants, improve them and steer them. [confirmed]
- CAP-08 Operate: Install and update with one command, diagnose the setup, open safe network access, and work on desktop and tablet with a keyboard layer. [confirmed]

## Key scenarios

- SCN-01: You open the board, launch a task, and the session runs in the embedded terminal with its state visible on the card. [confirmed]
- SCN-02: An agent asks a question in a session; it shows in the inbox with its project, you jump to the task, answer in its terminal, and the session continues. [confirmed]
- SCN-03: You promote a triage finding to a task and launch it. [confirmed]
- SCN-04: You start a new project through the intent wizard and see its plan. [confirmed]
- SCN-05: A reminder falls due; it shows in the inbox and, if enabled, arrives by mail. [confirmed]
- SCN-06: You open a project's file in the viewer, read a spec or a mockup, and edit a Markdown file in place. [confirmed]
- SCN-07: You open a project's Ship's Log and see its intent, capabilities and which scenarios are proven. [confirmed]
- SCN-08: You see the running campaigns of a project and launch the next step from the lane. [confirmed]
- SCN-09: A run reaches the design gate, shows mockups, and you decide in the app whether it goes on. [confirmed]
- SCN-10: You create a new assistant with the wizard: what it should do, which skill it uses, a check of that skill, when it wakes. [confirmed]
- SCN-11: You see your assistants in the organization overview and improve one: you edit its skill, change its settings, edit what it learned and fold that into the skill. [confirmed]
- SCN-12: An assistant wakes, Leadwright's service starts a session, and you join it. [confirmed]
- SCN-13: A proposing assistant waits for your approval; you approve once and what it executes is shown beforehand. [confirmed]
- SCN-14: You add your own action with a slash command, or pick a stack profile for a project. [confirmed]
- SCN-15: You install or update with one command, the diagnostics page says the setup is ready, and you open it from a tablet through the network access profile. [confirmed]
- SCN-16: You bring an existing project under Shipwright through the adopt door and see exactly what onboarding would write. [confirmed]
- SCN-17: You grade a project you do not own and read the result without anything being written into it. [confirmed]
