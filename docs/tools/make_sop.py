"""Generate docs/factory-sop.pdf (SOP-001). Usage: python3 docs/tools/make_sop.py docs/factory-sop.pdf

Requires reportlab and the Liberation Sans and DejaVu Sans Mono fonts."""
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table,
                                TableStyle, KeepTogether, PageBreak, ListFlowable, ListItem)

LIB = "/usr/share/fonts/truetype/liberation/"
DJV = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("Sans", LIB + "LiberationSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("Sans-Bold", LIB + "LiberationSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("Sans-Italic", LIB + "LiberationSans-Italic.ttf"))
pdfmetrics.registerFont(TTFont("Sans-BoldItalic", LIB + "LiberationSans-BoldItalic.ttf"))
pdfmetrics.registerFont(TTFont("Mono", DJV + "DejaVuSansMono.ttf"))
pdfmetrics.registerFont(TTFont("Mono-Bold", DJV + "DejaVuSansMono-Bold.ttf"))
from reportlab.pdfbase.pdfmetrics import registerFontFamily
registerFontFamily("Sans", normal="Sans", bold="Sans-Bold", italic="Sans-Italic", boldItalic="Sans-BoldItalic")
registerFontFamily("Mono", normal="Mono", bold="Mono-Bold", italic="Mono", boldItalic="Mono-Bold")

INK = colors.HexColor("#111318")
MUTE = colors.HexColor("#33394a")
COB = colors.HexColor("#1240e0")
BRICK = colors.HexColor("#b3311a")
RULE = colors.HexColor("#c9cfdf")
ZONE = colors.HexColor("#eef2ff")
WARN = colors.HexColor("#fff4e5")

body = ParagraphStyle("body", fontName="Sans", fontSize=11, leading=16, textColor=INK, spaceAfter=7, alignment=TA_LEFT)
small = ParagraphStyle("small", parent=body, fontSize=9.5, leading=13, textColor=MUTE, spaceAfter=4)
cell = ParagraphStyle("cell", parent=body, fontSize=10, leading=14, spaceAfter=0)
cellb = ParagraphStyle("cellb", parent=cell, fontName="Sans-Bold")
head = ParagraphStyle("head", parent=cell, fontName="Sans-Bold", textColor=INK)
h1 = ParagraphStyle("h1", fontName="Sans-Bold", fontSize=24, leading=29, textColor=INK, spaceAfter=6)
h2 = ParagraphStyle("h2", fontName="Sans-Bold", fontSize=16, leading=21, textColor=colors.HexColor("#0b2a99"), spaceBefore=16, spaceAfter=8)
h3 = ParagraphStyle("h3", fontName="Sans-Bold", fontSize=12.5, leading=17, textColor=INK, spaceBefore=10, spaceAfter=5)
code = ParagraphStyle("code", fontName="Mono", fontSize=9.5, leading=13.5, textColor=INK, leftIndent=8, rightIndent=8,
                      backColor=colors.HexColor("#f2f4f8"), borderColor=RULE, borderWidth=0.6, borderPadding=7,
                      spaceBefore=4, spaceAfter=12)
note = ParagraphStyle("note", parent=body, backColor=WARN, borderColor=colors.HexColor("#e8b36a"), borderWidth=0.6,
                      borderPadding=8, spaceBefore=4, spaceAfter=12)
crit = ParagraphStyle("crit", parent=note, backColor=colors.HexColor("#fdecea"), borderColor=BRICK)

W = letter[0] - 1.8 * inch


def P(t, s=body):
    return Paragraph(t, s)


def C(t):
    return f'<font name="Mono" size="9.5">{t}</font>'


def steps(items, start=1):
    return ListFlowable([ListItem(P(i), leftIndent=22, value=n) for n, i in enumerate(items, start)],
                        bulletType="1", start=start, bulletFontName="Sans-Bold", bulletFontSize=11,
                        leftIndent=22, spaceAfter=8)


def bullets(items):
    return ListFlowable([ListItem(P(i), leftIndent=16) for i in items], bulletType="bullet", start="•",
                        bulletFontName="Sans", leftIndent=16, spaceAfter=8)


def checks(items):
    return ListFlowable([ListItem(P(i), leftIndent=22) for i in items], bulletType="bullet", start="☐",
                        bulletFontName="Mono", bulletFontSize=12, leftIndent=22, spaceAfter=8)


def table(rows, widths, header=True):
    data = [[P(c, head if (header and r == 0) else (cellb if ci == 0 else cell)) for ci, c in enumerate(row)]
            for r, row in enumerate(rows)]
    t = Table(data, colWidths=[W * w for w in widths], repeatRows=1 if header else 0)
    style = [("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("LINEBELOW", (0, 0), (-1, -1), 0.5, RULE),
             ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
             ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6)]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dfe6fb")),
                  ("LINEBELOW", (0, 0), (-1, 0), 1.5, INK)]
        style += [("BACKGROUND", (0, r), (-1, r), colors.HexColor("#f6f8fd")) for r in range(2, len(rows), 2)]
    t.setStyle(TableStyle(style))
    return t


def on_page(canv, doc):
    canv.saveState()
    canv.setFont("Sans", 8.5)
    canv.setFillColor(MUTE)
    canv.drawString(0.9 * inch, 0.55 * inch, "SOP-001  Agent Software Factory: setup and operation  |  Draft 0.9  |  2026-12-09")
    canv.drawRightString(letter[0] - 0.9 * inch, 0.55 * inch, f"Page {doc.page}")
    canv.setStrokeColor(COB)
    canv.setLineWidth(3)
    canv.line(0.9 * inch, letter[1] - 0.55 * inch, letter[0] - 0.9 * inch, letter[1] - 0.55 * inch)
    canv.restoreState()


S = []
S += [P("Standard operating procedure SOP-001", ParagraphStyle("k", parent=small, fontName="Sans-Bold", textColor=COB, fontSize=10.5)),
      P("Agent Software Factory: setup and operation", h1)]
S.append(table([
    ["Document", "Details"],
    ["Repository", "github.com/peteb4ker/factory"],
    ["Owner", "Repository owner (sole operator and approver)"],
    ["Version", "Draft 0.9, 2026-12-09. This version matches the design in pull request #1. Names of workflows marked "
                "<i>(arrives with the factory PR)</i> exist once that PR is merged into <b>main</b>."],
    ["Time needed", "About 60 minutes for first-time setup (sections 5 to 9). About 10 minutes of your attention per job after that."],
], [0.22, 0.78]))
S.append(Spacer(1, 10))

S.append(P("1. Purpose", h2))
S.append(P("This SOP explains how to set up the Agent Software Factory securely and how to run it day to day. "
           "The factory turns a job you describe (in a GitHub issue or the dashboard) into a planned, built, tested "
           "and deployed app on Cloudflare. A Claude agent does the planning and coding. You approve every stage. "
           "It is designed to cost $0 to run."))

S.append(P("2. Scope", h2))
S.append(bullets([
    "In scope: account security, repository settings, secrets, environments, the dashboard, running jobs, "
    "reviewing output, maintenance and emergency procedures.",
    "Out of scope: writing apps by hand, and any app that needs a runtime other than JavaScript or TypeScript on "
    "Cloudflare Workers (not supported in version 1).",
]))

S.append(P("3. How it works in one paragraph", h2))
S.append(P("You file a job. A <b>plan agent</b> reads the repository and posts a plan on the issue. "
           "<b>Gate 1:</b> you approve the plan with a label. A <b>build agent</b> writes the code and tests under "
           f"{C('apps/')}. A separate job with no Claude token checks the change and opens a pull request. CI builds and tests "
           "it with no secrets present. <b>Gate 2:</b> you approve a preview deploy and try it. <b>Gate 3:</b> you "
           "merge the pull request. <b>Gate 4:</b> you approve the production deploy. The agent never holds a token "
           "that can push, merge or deploy."))

S.append(P("4. Roles", h2))
S.append(table([
    ["Role", "Responsibilities"],
    ["Owner (you)", "Only person who can trigger the factory or approve anything. Files jobs, reviews plans and code, "
                    "approves deploys, keeps secrets current, responds to alerts."],
    ["Plan agent", "Reads the repository and the job. Writes a plan. Read-only tools. No write access to GitHub."],
    ["Build agent", f"Writes code and tests under {C('apps/')}. Can run tests. Network limited to Anthropic, GitHub and npm. "
                    "No write access to GitHub."],
    ["Factory workflows", "Check every change, open pull requests, build with no secrets, and deploy only the prebuilt files "
                          "after your approval."],
], [0.22, 0.78]))

S.append(P("5. Prerequisites", h2))
S.append(checks([
    "A GitHub account that owns the repository.",
    "A Claude Pro or Max subscription.",
    "A computer with Claude Code installed (needed once, to create the agent's token).",
    "A free Cloudflare account (you create it in step 6.2).",
    "A password manager, for the tokens you create during setup.",
]))

S.append(P("6. Procedure A: secure your accounts", h2))
S.append(P("Do this first. Every other control assumes these accounts are not compromised.", body))
S.append(P("6.1 GitHub", h3))
S.append(steps([
    "Go to <b>Settings &gt; Password and authentication</b>. Add a passkey, and turn on two-factor authentication with an "
    "authenticator app. Save the recovery codes in your password manager.",
    "Go to <b>Settings &gt; Sessions</b> and sign out any session you don't recognise.",
    "Go to <b>Settings &gt; Applications</b> and revoke any app or OAuth access you no longer use.",
]))
S.append(P("6.2 Cloudflare", h3))
S.append(steps([
    "Create an account at dash.cloudflare.com (Free plan).",
    "Go to <b>My Profile &gt; Authentication</b>. Turn on two-factor authentication and save the backup codes.",
    "Go to <b>Workers &amp; Pages</b> and choose your <b>workers.dev subdomain</b>. Write it down: apps will live at "
    f"{C('app-NAME.SUBDOMAIN.workers.dev')}.",
    "Copy your <b>Account ID</b> from the Workers &amp; Pages overview page (right-hand side).",
]))
S.append(P("6.3 Claude", h3))
S.append(steps([
    "Make sure your Claude account uses a strong, unique password or single sign-on with two-factor authentication.",
]))

S.append(P("7. Procedure B: configure the repository", h2))
S.append(P("7.1 Fix the default branch (one time)", h3))
S.append(steps([
    f"Go to <b>Settings &gt; General &gt; Default branch</b>. Switch it to {C('main')}.",
    f"Go to <b>Code &gt; Branches</b>. Delete {C('claude/factory-scaffold')}. It is an older copy of the work in pull request #1.",
]))
S.append(P("7.2 Actions settings", h3))
S.append(P("Go to <b>Settings &gt; Actions &gt; General</b> and set:"))
S.append(table([
    ["Setting", "Value"],
    ["Actions permissions", "<b>Allow peteb4ker, and select non-peteb4ker, actions and reusable workflows.</b> Allow these, one per line: "
     + C("actions/checkout@*, actions/upload-artifact@*, actions/download-artifact@*, actions/setup-node@*, "
         "actions/dependency-review-action@*, step-security/harden-runner@*, github/codeql-action/*@*, ossf/scorecard-action@*")],
    ["Require SHA pinning", "Tick <b>Require actions to be pinned to a full-length commit SHA</b>."],
    ["Fork pull request workflows", "<b>Require approval for all external contributors.</b>"],
    ["Workflow permissions", "<b>Read repository contents and packages permissions.</b> Tick <b>Allow GitHub Actions to create "
     "and approve pull requests</b> (the factory needs it to open pull requests; no factory workflow approves or merges)."],
], [0.3, 0.7]))
S.append(P("7.3 Protect main with a ruleset", h3))
S.append(P(f"Go to <b>Settings &gt; Rules &gt; Rulesets &gt; New ruleset &gt; New branch ruleset</b>. Name it {C('protect-main')} and set:"))
S.append(checks([
    "Enforcement status: <b>Active</b>. Bypass list: <b>empty</b>, so the rules apply to you too.",
    "Target branches: <b>Include default branch</b>.",
    "Tick <b>Restrict deletions</b> and <b>Block force pushes</b>.",
    "Tick <b>Require a pull request before merging</b>. Set required approvals to <b>0</b>: you are the only reviewer, "
    "and GitHub doesn't let you approve your own pull requests. Your merge is the approval.",
    f"Tick <b>Require status checks to pass</b>. Add {C('CI result')} after the first CI run (step 10.4).",
]))
S.append(P("7.4 Code security", h3))
S.append(P("Go to <b>Settings &gt; Advanced Security</b> (or <b>Code security</b>) and turn on:"))
S.append(checks([
    "Dependabot alerts and Dependabot security updates.",
    "Secret scanning, and <b>Push protection</b>.",
    "Private vulnerability reporting.",
    "Leave CodeQL <b>default setup off</b>. The factory runs its own CodeQL workflow, and the two conflict.",
]))

S.append(P("8. Procedure C: secrets, environments and variables", h2))
S.append(Paragraph("<b>Rule:</b> secrets go only into the places named below, never into files, issues, comments or chat. "
                   "The repository is public.", crit))
S.append(P("8.1 Create the Claude token", h3))
S.append(steps([
    "On your own computer, run this command and complete the sign-in in your browser:",
]))
S.append(P("claude setup-token", code))
S.append(steps([
    "Copy the token it prints into your password manager. It is valid for one year. Write down today's date.",
], start=2))
S.append(P("8.2 Create the Cloudflare API tokens", h3))
S.append(steps([
    "In Cloudflare, go to <b>My Profile &gt; API Tokens &gt; Create Token</b>, and use the <b>Edit Cloudflare Workers</b> template.",
    "Account Resources: <b>Include</b> your account only. Zone Resources: the template requires a choice; pick your account. "
    "The factory never uses zone routes.",
    "Only if an app will use a D1 database: add the permission <b>Account &gt; D1 &gt; Edit</b>.",
    "TTL: set an end date one year from today.",
    f"Name it {C('factory-preview')} and create it. Copy the token.",
    f"Repeat steps 1 to 5 to create a second token named {C('factory-production')}.",
]))
S.append(P("8.3 Create the four environments", h3))
S.append(P("Go to <b>Settings &gt; Environments &gt; New environment</b>. For each environment, set <b>Deployment branches "
           f"and tags</b> to <b>Selected branches and tags</b> and add {C('main')}. Leave <b>Prevent self-review</b> unticked."))
S.append(table([
    ["Environment", "Required reviewer", "Secrets to add"],
    ["agent", "None (your label is the approval)", C("CLAUDE_CODE_OAUTH_TOKEN") + " = Claude token"],
    ["preview", "You", C("CLOUDFLARE_API_TOKEN") + " = factory-preview token<br/>" + C("CLOUDFLARE_ACCOUNT_ID") + " = Account ID"],
    ["production", "You", C("CLOUDFLARE_API_TOKEN") + " = factory-production token<br/>" + C("CLOUDFLARE_ACCOUNT_ID") + " = Account ID"],
    ["dashboard", "You", C("CLOUDFLARE_API_TOKEN") + " = factory-production token<br/>" + C("CLOUDFLARE_ACCOUNT_ID") + " = Account ID"],
], [0.2, 0.3, 0.5]))
S.append(P("8.4 Repository variables", h3))
S.append(P("Go to <b>Settings &gt; Secrets and variables &gt; Actions &gt; Variables</b>. These are not secret."))
S.append(table([
    ["Variable", "Value", "Purpose"],
    ["FACTORY_ENABLED", C("false") + " for now", f"Kill switch. Agent workflows run only when it is exactly {C('true')}."],
    ["CLAUDE_TOKEN_CREATED", "Date from 8.1, e.g. " + C("2026-12-09"), "Opens a reminder issue 30 days before the token expires."],
    ["FACTORY_MODEL", "Optional", "Model for the agents. Leave unset to use your plan's default."],
    ["FACTORY_MAX_TURNS_PLAN", "Optional, default 40", "Caps how long the plan agent may work."],
    ["FACTORY_MAX_TURNS_BUILD", "Optional, default 80", "Caps how long the build agent may work."],
    ["FACTORY_AGENT_SANDBOX", "Leave unset", f"Agent command sandbox is on unless this is {C('false')}. Only turn it off if a run "
                                              "reports the sandbox is unavailable, and tell Claude."],
], [0.37, 0.23, 0.40]))

S.append(P("9. Procedure D: the dashboard", h2))
S.append(Paragraph("Do this section after pull request #1 (with the dashboard) is merged into main.", note))
S.append(P("9.1 Deploy the dashboard once", h3))
S.append(steps([
    "Go to <b>Actions &gt; Deploy dashboard</b> <i>(arrives with the factory PR)</i> and click <b>Run workflow</b>.",
    "When the run pauses, click <b>Review deployments</b>, tick <b>dashboard</b>, and approve.",
    f"Note the URL from the run summary: {C('https://factory-dashboard.SUBDOMAIN.workers.dev')}.",
]))
S.append(P("9.2 Create the dashboard's GitHub App", h3))
S.append(steps([
    "Go to your GitHub <b>Settings &gt; Developer settings &gt; GitHub Apps &gt; New GitHub App</b>.",
    "Name: something unique, e.g. <b>factory-dashboard-peteb4ker</b>. Homepage URL: the dashboard URL.",
    f"Callback URL: the dashboard URL followed by {C('/auth/callback')}. Tick <b>Expire user authorization tokens</b>. "
    "Leave <b>Request user authorization during installation</b> and <b>Enable Device Flow</b> unticked.",
    "Webhook: untick <b>Active</b>.",
    "Repository permissions: <b>Issues</b> Read and write, <b>Pull requests</b> Read and write, <b>Contents</b> Read-only, "
    "<b>Actions</b> Read-only. Everything else: No access. Account permissions: none.",
    "Where can this app be installed: <b>Only on this account</b>. Click <b>Create GitHub App</b>.",
    "Copy the <b>Client ID</b>. Click <b>Generate a new client secret</b> and copy it to your password manager.",
    f"Click <b>Install App</b>, choose <b>Only select repositories</b>, and select {C('factory')}.",
]))
S.append(P("9.3 Give the dashboard its secrets", h3))
S.append(steps([
    f"In Cloudflare, go to <b>Workers &amp; Pages &gt; factory-dashboard &gt; Settings &gt; Variables and Secrets</b>.",
    f"Add three variables of type <b>Secret</b>: {C('GITHUB_CLIENT_ID')}, {C('GITHUB_CLIENT_SECRET')} and {C('SESSION_KEY')}.",
    f"For {C('SESSION_KEY')}, generate a random value on your computer with the command below and paste the output:",
]))
S.append(P("openssl rand -base64 32", code))
S.append(P("9.4 Check sign-in", h3))
S.append(checks([
    "Open the dashboard and sign in with GitHub. You see the job list.",
    "Open it in a private window while signed in to a different GitHub account. Sign-in is refused.",
]))

S.append(P("10. Procedure E: switch on and smoke test", h2))
S.append(steps([
    "Go to <b>Actions &gt; Factory setup</b> <i>(arrives with the factory PR)</i> and run it once. It creates the factory's labels.",
    f"Set the variable {C('FACTORY_ENABLED')} to {C('true')}.",
    "File a small first job, for example: <i>\"Change the hello app greeting to Good morning.\"</i> Follow section 11 to the end.",
    f"After that job's first CI run, edit the {C('protect-main')} ruleset and add {C('CI result')} as a required status check.",
]))

S.append(P("11. Operating procedure: running a job", h2))
S.append(table([
    ["#", "You do", "Where", "Done when"],
    ["1", "File the job: what to build or change, who it is for, must-haves.", "Issues &gt; New issue &gt; <b>Factory job</b>, or the dashboard",
     f"Issue shows {C('factory:planning')}"],
    ["2", "Wait about 2 to 5 minutes for the plan.", "The issue", f"Plan comment posted; label {C('factory:plan-ready')}"],
    ["3", "Review the plan with checklist 12.1.", "The issue", "You are happy, or you have feedback"],
    ["4", f"<b>Gate 1.</b> Approve: add label {C('factory:approved')}. Or comment {C('/replan &lt;feedback&gt;')}.",
     "The issue or dashboard", f"Label {C('factory:building')}"],
    ["5", "Wait about 5 to 20 minutes for the build.", "The issue", f"Pull request opened; label {C('factory:in-review')}"],
    ["6", "Review the pull request with checklist 12.2. Wait for CI to pass.", "The pull request", "CI result is green"],
    ["7", "<b>Gate 2.</b> Approve the preview: open the <b>Deploy preview</b> run, click <b>Review deployments</b>, approve.",
     "Actions", "Preview URL posted on the pull request"],
    ["8", "Try the preview. Comment " + C("/revise &lt;feedback&gt;") + " to send it back, then repeat from step 6.",
     "Preview URL", "It works as asked"],
    ["9", "<b>Gate 3.</b> Merge the pull request (squash and merge).", "The pull request", "Issue closes automatically"],
    ["10", "<b>Gate 4.</b> Approve the production deploy in the <b>Deploy production</b> run.", "Actions", "Live URL in the run summary"],
    ["11", "Open the live URL and check it.", "Browser", "Done"],
], [0.05, 0.43, 0.24, 0.28]))

S.append(P("12. Review checklists", h2))
S.append(P("12.1 Before approving a plan", h3))
S.append(checks([
    f"The target folder under {C('apps/')} is right, and it says whether the app deploys.",
    "New dependencies are few, well known and justified.",
    "Data storage and any secrets you must create are listed and make sense.",
    "Security notes cover input handling and access control for anything that accepts data.",
    "Nothing in the plan asks to touch files outside the app, contact other services, or relax a control.",
]))
S.append(P("12.2 Before merging a pull request", h3))
S.append(checks([
    f"<b>Files changed</b> are only under {C('apps/NAME/')}. (The factory enforces this, but look anyway.)",
    f"New dependencies match the plan, and {C('package-lock.json')} changes only for them.",
    "No secrets, keys or tokens appear in the diff. Secret scanning raised no alert.",
    "Tests exist for the new behaviour, and CI result is green, including dependency review.",
    "Look for: user input inserted into HTML (cross-site scripting), unvalidated input, or a call to an unexpected domain.",
    "The agent's <b>Security notes</b> section reports nothing suspicious. If it reports a suspected injection attempt, "
    "do not merge; see section 15.",
]))

S.append(P("13. Reference: labels and commands", h2))
S.append(table([
    ["Label or command", "Meaning", "Set by"],
    [C("factory:job"), "This issue is a factory job", "Issue form or dashboard"],
    [C("factory:planning"), "Plan agent is working", "Factory"],
    [C("factory:plan-ready"), "Plan posted, waiting for you", "Factory"],
    [C("factory:approved"), "Gate 1: build this plan", "<b>You</b>"],
    [C("factory:building"), "Build agent is working", "Factory"],
    [C("factory:in-review"), "Pull request open for your review", "Factory"],
    [C("factory:failed"), "A step failed; the comment links the log", "Factory"],
    [C("/replan &lt;feedback&gt;"), "Comment on the issue: plan again with your feedback", "<b>You</b>"],
    [C("/revise &lt;feedback&gt;"), "Comment on the pull request: change the code", "<b>You</b>"],
], [0.32, 0.46, 0.22]))
S.append(P("Labels and commands from anyone other than you are ignored.", small))

S.append(P("14. Maintenance", h2))
S.append(table([
    ["When", "Task"],
    ["Weekly", "Merge or close Dependabot pull requests. Check <b>Security</b> for CodeQL and secret-scanning alerts."],
    ["Monthly", "Read the OpenSSF Scorecard result. Remove apps and preview workers you no longer use."],
    ["Every 12 months", f"Rotate the Claude token (repeat 8.1, update the {C('agent')} secret and {C('CLAUDE_TOKEN_CREATED')}). "
                        "Rotate both Cloudflare tokens before they expire. A reminder issue opens 30 days ahead."],
    ["Every 6 months", "Rotate the dashboard's GitHub App client secret and update it in Cloudflare."],
], [0.2, 0.8]))

S.append(P("15. Emergency procedures", h2))
S.append(table([
    ["Situation", "Do this now"],
    ["Stop all agent activity", f"Set {C('FACTORY_ENABLED')} to {C('false')}. To stop every workflow, go to <b>Settings &gt; Actions &gt; "
                                "General</b> and choose <b>Disable actions</b>."],
    ["Suspected Claude token leak", f"Revoke the token from your Claude account settings. Create a new one (8.1) and update the {C('agent')} "
                                    "environment secret. Review recent Actions runs."],
    ["Suspected Cloudflare token leak", "In Cloudflare <b>API Tokens</b>, roll or delete the token. Update the environment secret. "
                                        "Check <b>Workers &amp; Pages</b> for workers you didn't create."],
    ["Suspected dashboard compromise", f"Replace {C('SESSION_KEY')} (signs everyone out). Regenerate the GitHub App client secret. "
                                       "Review recent issue and pull-request activity."],
    ["Bad production deploy", "In Cloudflare, open the worker &gt; <b>Deployments</b> and roll back to the previous version. "
                              "Then revert the change with a pull request."],
    ["Agent output looks malicious", "Do not merge. Close the pull request and delete its branch. Set the kill switch to false, "
                                     "then read the run log and the job's comments to find the injected text."],
], [0.28, 0.72]))

S.append(P("16. Known limits", h2))
S.append(bullets([
    "<b>Public repository.</b> Code, plans, issues and run logs are readable by anyone. Never put proprietary code or data in it.",
    "<b>Usage limits.</b> Agent runs count toward your Claude plan's usage limits, shared with your own use.",
    "<b>Version 1 scope.</b> JavaScript or TypeScript apps on Cloudflare Workers, with optional KV, D1 and R2 storage.",
    "<b>First runs.</b> The network allowlist may block a host the first time. The run log names it; ask Claude to review "
    "before adding it.",
    "<b>You are the last line of defence.</b> The gates only help if you read what you approve.",
]))

S.append(P("17. Inventory of secrets", h2))
S.append(table([
    ["Secret", "Stored in", "Grants", "Expires"],
    ["Claude token", "GitHub environment " + C("agent"), "Running Claude on your plan", "1 year"],
    ["Cloudflare preview token", "GitHub environment " + C("preview"), "Edit Workers on your account", "Date you set"],
    ["Cloudflare production token", "GitHub environments " + C("production") + ", " + C("dashboard"), "Edit Workers on your account", "Date you set"],
    ["GitHub App client secret", "Cloudflare, dashboard worker", "Signing you in to the dashboard", "Until rotated"],
    ["Session key", "Cloudflare, dashboard worker", "Encrypting dashboard sessions", "Until rotated"],
], [0.27, 0.29, 0.28, 0.16]))


def paginate(flow):
    """Start a new page before a heading when too little room is left under it."""
    from reportlab.platypus import CondPageBreak
    out = []
    for f in flow:
        if isinstance(f, Paragraph) and f.style.name in ("h2", "h3"):
            out.append(CondPageBreak((2.0 if f.style.name == "h2" else 1.5) * inch))
        out.append(f)
    return out


def build(path):
    doc = BaseDocTemplate(path, pagesize=letter, leftMargin=0.9 * inch, rightMargin=0.9 * inch,
                          topMargin=0.85 * inch, bottomMargin=0.85 * inch,
                          title="SOP-001 Agent Software Factory: setup and operation", author="Factory owner",
                          subject="Standard operating procedure")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="f")
    doc.addPageTemplates([PageTemplate(id="p", frames=[frame], onPage=on_page)])
    doc.build(paginate(S))


if __name__ == "__main__":
    build(sys.argv[1])
