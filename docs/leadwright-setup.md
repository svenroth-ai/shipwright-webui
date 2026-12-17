# Leadwright setup and field guide

[Command Center user guide](guide.md)

Open **Settings > Leadwright > Go to setup** on the computer running Command
Center, using its local loopback address. These setup changes are for the local
operator. When the organisation is ready, **Open Org** takes you to its chart or
to **Create the first assistant**.

Standard production deployment prepares Leadwright from verified Git snapshots
when the official Leadwright and Shipwright Skill Check checkouts are beside
Command Center. The server discovers the prepared runtime from its deployment
receipt. For a custom installation, the optional server setting
`SHIPWRIGHT_LEADWRIGHT_CHECKOUT` takes precedence and points to a compatible,
built Leadwright checkout. If Settings reports **Leadwright installation
unavailable**, address the installation finding before starting organisation
setup. See the [Leadwright setup guide](https://github.com/svenroth-ai/leadwright/blob/main/docs/leadwright-setup.md)
for host prerequisites and configuration.

## Set up the organisation

| Field | What to enter |
| --- | --- |
| **Cloud folder protection** | Choose **Protect cloud folders** if the computer has folders Leadwright should protect. Enter each top-level sync folder, one full path per line, such as `C:/Users/Sam/OneDrive`. Choose **Local only** when there are no synced folders to protect. |
| **Additional skill folders** | Enter full paths to skill search folders, one per line, such as `C:/Skills`. Leave this blank to use the bundled Observer when it is available. If setup reports it missing, supply an existing skill folder as prompted. |
| **Projects eligible for observation** | Choose registered projects, enter existing local project folders such as `C:/Projects/Studio`, or use both. A manual path works without registering the project in Command Center. This list makes projects eligible. You still grant folder and observation access to each assistant separately. |

To extend the lists later, open **Settings > Leadwright > Add skill and project
folders** from the same local address. Enter **Additional skill search folders**
or choose registered and manually entered project folders. Each assistant uses
one active skill. Switch it in the assistant's **Skill** setting in Org. If
Leadwright is running, restart it from Org to load the added folders.

## Add a shared profile (optional)

After setup, choose **Set up shared profile (optional)**. Later, open **Org >
Organization documents > Edit shared profile**. Add only the background
and preferences every assistant should know. Assistants read the profile
from their next session. It grants no permissions and imports no personal files.

The editor creates `principal.md` on the first save if it is missing.
The existing document viewer stays read-only. Approved learnings are
shown separately and kept exactly as recorded. If the profile changes
before you save, the editor keeps your draft so you can review it before
loading the current profile.

## Start with a new or existing skill

Choose **Create a new skill** to describe one concrete job. Claude asks about decisions that affect the result. Try “Compare product promises with development decisions and draft a question about any contradiction.” There is one shared draft per organisation. Reopen **Create a new skill** to continue after closing the wizard. **Start over** clears the conversation after confirmation. It keeps any saved skill.

Each send uses a USD 0.50 estimate limit plus another USD 0.50 for the prompt review when a plan is ready. No assistant budget exists yet. Review the proposed capabilities and examples. Expand **Prompt review** for findings and suggested edits. Ask for revisions before saving. The report is advice and does not grant permissions or apply edits. **Save and check skill** saves a separate skill and runs the normal skill check. You can then finish assistant setup.

**Use an existing skill** lets you proceed without authoring. **Tailor a copy with Claude** uses the selected instructions as a reference. Review the new skill independently. Files and permissions of the original are not copied.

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
  and resumes, or enter a positive amount and select **Sonnet 5.5** under
  **Claude model for capped starts**. The rolling seven-day check uses API list-price
  equivalents for admission. Costs can continue during a running session.

## Run Leadwright and review its output

The organisation shares one background Leadwright process. If it is stopped,
**Start Leadwright after saving** is an explicit choice in the assistant wizard.
A running daemon picks up a saved assistant automatically and survives a
Command Center restart. Use **Start Leadwright** or **Stop Leadwright** in Org.
Stopping pauses automatic work for every assistant in the organisation. Use
**Check again** when the status cannot be confirmed.

**Mark as reviewed** records that you reviewed existing learning lines. Edit
skill guidance through the checked skill editor. **Record review request** in
the Inbox logs a plugin review request. You can inspect its observation evidence
in the same Inbox entry. Implementing a plugin change needs separate approval.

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

Choose **Improve skill** next to a personal learning. Review the learning and
the cost before choosing **Create suggestion**. Each request can use up to
USD 0.50 of the assistant's budget. A new suggestion replaces the previous
draft for this skill. The skill stays unchanged until you approve it.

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

## Observe work and review messages

Open an assistant and choose **Manage observation access**. For each client,
select individual sessions or a project. Choose either or both options.

* **Learn from me** uses your instructions and corrections. This is the
  default for existing observation sources.
* **Follow the work** tracks what the agent reports. An agent's report
  can inform a review even when you say nothing. It does not establish a
  personal preference.

Watching a project grants no permission to contact its sessions.
A Watches assistant cannot send notes. With Proposes, review drafts in
**Inbox > Review messages**. Approval keeps the draft unsent.
**Queue message** makes it available for the next prompt in that session.
A budget stop, a spending cap or missing pickup prevents manual queueing.

### Connect a receiving session

1. Open **Message access > Manage destinations**. Check the project,
   client and session ID. Choose how long to allow access, then **Allow session**.
2. Under **Delivery settings**, expand the one-time setup for Claude Code
   or Codex. On the Leadwright computer, open the local WebUI and choose
   **Preview settings**. Review the two entries under **View settings**.
   Merge them with your existing settings as shown. Keep existing entries.
3. Reopen the client, check both entries with `/hooks` and review any trust
   prompts. Choose **Enable pickup** for that session in the WebUI.
   This does not start a session or interrupt ongoing work.
4. Try a disposable session first. After its next prompt, check **Message history**.
   A receipt confirms delivery only. If no receipt arrives after handoff,
   check the session before sending another note. There is no automatic retry.

With Acts, **Allow without review** is a separate choice per session.
Choose a daily limit of one to four messages. Only your own input can
support this shortcut. Use **Require my review** to turn it off.
The receiving session may use additional tokens. Leave spending limits in
place if you need them. You can still review drafts.

Use **Cancel message** to withdraw a queued note before pickup.
**Disable pickup** stops the connection. **Remove access** revokes the
destination independently of observation.
