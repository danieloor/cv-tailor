# JD-Tailored CV Generator: a CV in your structure, in the job's language, in under an hour

> **Release:** first release · **Kind:** web app · **Owner:** danieloor

The tracker is GitHub Issues on the repository the factory setup creates.

## Problem

A senior IT professional with 30 years of experience, applying to 1–3 roles a week, needs a CV tailored to each job description (JD). Tailoring by hand takes half a day or more per CV, and the result still misses the JD's keywords, reads generically, and drifts from the intended structure and ~3-page length. That is up to 1.5 working days a week spent reformatting instead of applying, and weaker CVs lower the odds of passing screening (ATS and human).

## Evidence

- Hand-tailoring takes half a day or more per CV (Daniel, 2026-10-13).
- Hand-tailored CVs miss keywords, read generic, and drift in format and length (Daniel, 2026-10-13).
- Volume is 1–3 CVs a week during an active search (Daniel).
- ATS must parse a CV before it can match it; multi-column layouts, tables, headers and footers are common parse failures (web research, directional).
- Key terms should use the JD's exact wording inside experience bullets, not just be listed (web research, directional).
- ~3 pages is acceptable for senior leaders; detail the last 10–15 years, condense earlier roles (web research, directional).
- Invented claims backfire at interview; generic phrasing without figures reads as AI-written (web research, directional).
- Daniel's demo CV uses a layout that is not ATS-safe; the export must keep its look with every piece of content as real text (Daniel's own test, 2026-10-14).
- Assumption: no baseline interview rate exists. Validate by recording every application and its outcome from the first use.

## Why build it, and why now

The raw material (30 years, spread across 13 past CVs) is rich; the bottleneck is choosing and re-presenting the right parts for each JD, which an AI model does well when it is held to real source material. Today's cope is copying the closest past CV and editing it: that starts from one CV instead of the whole history, and applies best practice only when remembered. Now: an active job search makes the time cost acute, and it doubles as a real project for the agentic coding course.

## Users and the job

- **Primary user:** Daniel, senior IT professional, applying to 1–3 roles a week. Trigger: finds a JD worth applying to.
- **Job:** When I find a job I want to apply for, I want a CV in my usual structure that presents my most relevant experience in that JD's language, so I can apply the same day with a CV that competes.
- **Not for:** other job seekers, recruiters, clients (a possible later direction).

## The bet

- **Hypothesis:** If we ship a generator that turns a JD into a CV in the demo structure, drawn only from Daniel's real CVs, Daniel will use it for every application and get recruiter interviews, because the CVs match each JD's language with real evidence.
- **Signal:** recruiter interviews among applications sent with a CV from the tool.
- **Command:** `bun run stats` prints one line per exported CV (date, JD title, interviewed yes/no) and a total line `applications: N  interviews: M`. Phase 1 builds this command.
- **Threshold:** at least 1 recruiter interview from the applications sent with the tool (target: the first 6).
- **Window:** 3 weeks from the first application sent with the tool.
- **Wrong if:** no recruiter interview in the window, or Daniel goes back to tailoring a past CV by hand for any application in the window.
- **Secondary signal:** JD to ready-to-send CV in under 1 hour, self-timed.

## Outcome

- Daniel pastes a JD and gets a ~3-page CV in the demo structure, drawn from all his past CVs.
- Every claim not traceable to a source CV is flagged for approve or reject; experience he adds is kept for future CVs.
- He sees which JD key terms the CV covers and misses, and a fit score from 1 to 10 with its reasoning.
- He downloads DOCX and PDF that survive a plain-text parse.
- Every application and its interview outcome is recorded.

## Invariants

- Nothing is invented: a claim not traceable to the source CVs or to Daniel's own additions is flagged, never silently added.
- The structure is fixed: sections and their order always match the demo CV; only content and emphasis change.
- Every exported file passes the plain-text parse check (reading order, headings, dates and bullets survive).
- The repository is public, and the whole project stays free (decided by Daniel, 2026-12-02). Daniel's CVs and JDs, including the contact details, photo and date of birth in them, may be committed and used in issues and pull requests (decided by Daniel, 2026-12-02).
- Generation uses Daniel's own Claude subscription through Claude Code; the app never needs or asks for an API key.
- The app starts and every test passes without Claude Code signed in; tests never call Claude.

## Acceptance

- [ ] Pasting a new JD produces a CV whose section headings, in order, equal the demo CV's, drawn from all 13 past CVs.
- [ ] The exported DOCX of that CV is 3 pages, give or take one.
- [ ] Every bullet either links to a source CV or is flagged; an approved addition is available to the next CV.
- [ ] The fit view lists covered and missing JD key terms and a 1–10 score with reasoning.
- [ ] DOCX and PDF exports both pass the plain-text parse check.
- [ ] `bun run stats` lists every exported CV and its interview outcome.

## Phases

### Phase 1: One JD, one CV, from the demo CV (walking skeleton)

- **Proves:** a pasted JD can become a downloadable CV in the demo structure, end to end, and the bet can be counted.
- **Outcome:** Daniel opens the app, pastes a JD, presses Generate, and downloads a DOCX rewritten from the demo CV alone, in its structure, using the JD's wording.
- **Acceptance:**
  - [ ] The app starts with one command; pasting a JD and pressing Generate shows a CV whose section headings, in order, equal the demo CV's, with a DOCX download. When Claude Code isn't installed or signed in, Generate says so instead of failing.
  - [ ] A generated CV is still listed after the app restarts.
  - [ ] `bun run stats` prints `applications: 0  interviews: 0` with no data; marking a CV as interviewed in the app changes its line.
  - [ ] One command runs every test, and CI runs it on every pull request.
- **Before Phase 2 is filed:** Phase 1 is merged and Daniel has generated one CV from a real JD and opened the DOCX.

### Phase 2: The whole history

- **Proves:** the CV draws on all 13 past CVs, not just the demo.
- **Outcome:** Daniel adds his past CVs once; each generated CV picks the most relevant material from all of them and condenses older roles.
- **Acceptance:**
  - [ ] Adding the past CVs reports how many were read, and adding them again creates no duplicates.
  - [ ] For a JD that names a skill found only in a past CV, the generated CV contains that skill in a bullet.
- **Before Phase 3 is filed:** Phase 2 is merged and one real CV draws on at least one past CV other than the demo.

### Phase 3: Truthful review

- **Proves:** every claim is traceable or flagged, and Daniel's additions are kept.
- **Outcome:** each bullet shows its source or a flag; Daniel approves or rejects flags and adds missing experience, which future CVs can use.
- **Acceptance:**
  - [ ] Every bullet in a generated CV links to a source CV or is flagged.
  - [ ] Rejecting a flagged bullet removes it from the CV and from the export.
  - [ ] Experience Daniel adds appears as a source in the next generated CV.
- **Before Phase 4 is filed:** Phase 3 is merged and one real CV has been reviewed with no unflagged invented claim.

### Phase 4: Fit view and safe export

- **Proves:** Daniel can judge fit before sending, and the files parse.
- **Outcome:** a fit view with covered and missing key terms and a 1–10 score with reasoning; DOCX and PDF exports that pass the parse check.
- **Acceptance:**
  - [ ] The fit view lists covered and missing JD key terms and a score from 1 to 10 with reasoning. (Landed early through #9: a downloadable coverage report in the JD's own structure, each requirement with its covering CV items or "missing", and the JD's job facts listed apart (#17). The on-screen view and the score are still open.)
  - [ ] A PDF download is offered beside DOCX.
  - [ ] An automated check extracts plain text from both exports and finds every heading, date and bullet in order.
- **Before the bet's window starts:** Phase 4 is merged and Daniel sends the first application with a CV from the tool.

## Non-goals

- Serving anyone but Daniel: no sign-up, login, client or recruiter use.
- A local (on-own-hardware) model: this release uses Claude through Daniel's subscription.
- The paid Anthropic API.
- Ingesting wider career documents (projects, materials): a later release.
- Changing the CV structure per JD.
- Cover letters, application submission, job search or job-board integration.
- Inventing experience: inference is allowed only when flagged and approved.

## Open questions

- [ ] Exact length tolerance for "~3 pages". Settled by Daniel after Phase 1's first real CV. Confirm: 3 pages, give or take one.
- [ ] Key-term coverage target. Settled after the first 3 real CVs.
- [ ] How the 1–10 fit score is shown to be honest. Settled by comparing scores with interview outcomes at the end of the window.
- [ ] Confirm: a phone screen with a recruiter counts as an interview.
- [ ] Confirm: at 1–3 applications a week, 6 applications may not all fit in 3 weeks; the bet is judged on the applications sent inside the window.
- [ ] Generation runs on Daniel's Claude Max subscription (`claude -p`), so it shares usage limits with his coding sessions and the factory. Decided (Daniel, 2026-12-02): no Anthropic API. CV content is sent to Anthropic.
