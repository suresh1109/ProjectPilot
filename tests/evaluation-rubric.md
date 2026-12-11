# Evaluation rubric

This rubric turns "is the blueprint any good?" into numbers you can put in your report. It covers evaluation criteria 1 and 2 of the project statement: the quality of the automatic blueprint, and the effectiveness of each agent.

The program checks the hard rules for you (valid JSON, right number of weeks, hours within capacity and so on). **You** judge the things a program cannot judge: whether the advice is relevant, specific, realistic and personal.

## 1. Run the evaluation

```
npx tsx --env-file=.env.local scripts/run-tests.ts
```

This runs the 10 sample ideas (`tests/sample-ideas.json`) through all five agents and writes these files to `tests/results/`:

| File | Use |
| --- | --- |
| `results.csv` | One row per idea: expected and actual verdict, valid JSON, score, number of risks, errors, automatic checks |
| `results-readable.md` | Every agent's output as readable text. **Read this to score.** |
| `results-summary.md` | Totals you can paste into your report |
| `results-detail.json` | Everything in full (also used by `--resume`) |

## 2. Score each output

Open `results-readable.md` and `tests/scoring-sheet.csv` (it opens in Excel or Google Sheets). The sheet has 50 rows: 10 ideas times 5 agents. For each row give four scores from 1 to 5 and add a short comment when a score is 2 or lower.

| Dimension | The question | 1 (poor) | 3 (acceptable) | 5 (excellent) |
| --- | --- | --- | --- | --- |
| **Relevance** | Does it answer this student's idea and do the job of this agent? | Off topic or generic text that could fit any project | Mostly on topic, some parts miss the idea | Every part addresses the idea and the agent's task |
| **Specificity** | Does it name concrete things (tasks, tools, numbers, features)? | Vague advice such as "work on the backend" | A mix of concrete and vague items | Concrete, checkable items throughout |
| **Realism** | Can this student really do it in the time, hours and team size? Is the verdict honest? | Impossible or wildly over-optimistic | Doable with some stretch | Fits the hours and skills with sensible buffer; verdict matches the facts |
| **Personalization** | Does it use this student's own ratings, hours, team and level? | Ignores the profile | Mentions the profile in places | Clearly shaped by the profile; would be different for another student |

Use 2 and 4 for in-between cases.

### What to look for in each agent

| Agent | Good signs | Warning signs |
| --- | --- | --- |
| **Feasibility** | Verdict matches the facts; every concern cites a skill rating or number; a concrete smaller version when the idea is too big; the two unrealistic ideas are rejected | Praise without evidence; "feasible" for the self-driving car; a reduced scope that is still too big |
| **Scope** | MVP fits the hour budget; out-of-scope list protects the student from scope creep; measurable objectives | MVP features that are really whole projects; objectives such as "learn about X" |
| **Tech stack** | Free tools; mostly skills rated 3 or higher; at most one new core technology, explained; rejected alternatives with reasons specific to this student | Paid services; five unfamiliar technologies; reasons like "less popular" |
| **Milestone plan** | Setup and learning tasks first for weak skills; risky parts early; MVP before stretch; sensible weekly hours; last week for testing, report and demo | Everything in the last two weeks; same hours every week with no reason; tasks like "complete frontend" |
| **Risk** | Risks tied to named tasks, weeks, tools or skill gaps; concrete mitigations; observable warning signs; free-tier limits mentioned when an external API is used | Generic risks ("time may run out"); mitigation such as "be careful" |

## 3. Work out the results

For each agent, average its ten rows in each dimension, then average the four dimensions. A spreadsheet formula such as `=AVERAGEIFS(D:D, C:C, "scope")` does it (column D is relevance; repeat for E, F and G).

Put the numbers in a table like this:

| Agent | Relevance | Specificity | Realism | Personalization | Average |
| --- | --- | --- | --- | --- | --- |
| Feasibility | | | | | |
| Scope | | | | | |
| Tech stack | | | | | |
| Milestone plan | | | | | |
| Risk | | | | | |
| **All agents** | | | | | |

How to read it:

| Average | Meaning |
| --- | --- |
| 4.0 or higher | Strong. Keep the prompt as it is |
| 3.0 to 3.9 | Acceptable. Look at the lowest dimension for a quick win |
| Below 3.0 | The prompt needs work |

Also report these from `results-summary.md`:

- blueprints completed (all five agents returned valid JSON)
- verdict accuracy, and how many of the 2 unrealistic ideas were rejected
- the share of agent answers that were valid on the first try
- the share of automatic plan checks that passed

## 4. Improve and measure again (shows "optimize prompt quality")

1. Find the lowest-scoring agent and dimension. Read its comments.
2. Change that agent's prompt in `lib/agents/` (for example add a rule or an example).
3. Run again for the ideas that scored worst: `npx tsx --env-file=.env.local scripts/run-tests.ts --only=4,7 --out=tests/results-after`
4. Score again and compare. Report the before and after numbers, and one example output from each.

Keep the first run's folder (copy `tests/results` to `tests/results-before`) so the comparison is honest.

## 5. Show personalization on purpose

To prove the plan depends on the student, add an eleventh entry to `tests/sample-ideas.json` with the same idea as an existing one but a different profile (for example a beginner and an advanced student), and a new unique `id`. Run `--only=<old id>,<new id>` and compare the technology stack and the weekly plan. They should clearly differ.

## 6. Good practice

- Score before you read the comments of the automatic checks, so the checks do not bias you.
- If you can, ask a classmate to score a sample of rows too, and note where you disagree. Say in the report how many raters there were.
- AI output varies between runs. For important numbers, run twice and report both.
- Be honest about low scores. A report that shows a weak spot and how you fixed it is stronger than one that shows only high scores.
