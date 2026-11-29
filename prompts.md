# Prompt History

This file logs the user prompts used to design, implement, verify, and document the Sezzle Calculator application.

## Turn 1 | Orchestrator Gemini 4 Neon (Extra High) — `2026-11-29 21:32:15 +03:00`

```text
/swarm Read `assignment.md` in the workspace root first. It is the single source of truth for all requirements. Treat `assignment.md` as read-only and do not modify it

-Installed Skills to Use:
--Documentation & Web Standards:`context7-mcp`, `modern-web-guidance`
--Frontend & UI/UX: `frontend-design`, `vercel-react-best-practices`, `web-design-guidelines`
--Backend: `go-code-review`
--Docker: `docker-development`
--Debugging: `chrome-devtools`, `a11y-debugging`

-Engineering & Quality Standards
--Implement all core requirements plus the optional items from `assignment.md` cleanly, without overengineering or adding unrequested slop
-- Prioritize correctness, idiomatic code
-- Keep external dependencies minimal and justified
-- Never fabricate command outputs, test results, or coverage metrics

--Execution Plan
Coordinate the work in structured phases with clear ownership:

1.
   - Read `assignment.md` thoroughly and inspect local toolchain availability
   - Define and lock the repository layout, API contract (endpoints, request/response/error schemas, status codes, edge-case semantics), and verification criteria before swarm

2.
   - Assign dedicated workers with non-overlapping ownership 
   - Each worker must deliver clean, idiomatic code plus comprehensive unit tests and passing lint/type/vet checks for its layer

3.
   - Integrate all layers and verify the full stack running live end-to-end
   - Use `chrome-devtools` and `a11y-debugging` to verify real frontend to backend requests, error handling, desktop and mobile responsive layouts
   - Verify containerized setup

4.
   - Run full test suites with race detection , linters, type checks, and generate real coverage reports for both layers
   - Write a clear, thorough `README.md` covering every item requested in `assignment.md` using verified commands and actual measured coverage numbers
   - Create and maintain `prompts.md` in the repository root containing the actual user prompts (this initial prompt included), cleanly formatted by turn/timestamp, and reference `prompts.md` from `README.md`.
   - Organize the repository with a clean `.gitignore` and logical, readable Git commits. Note in your final summary whether `assignment.md` was left untracked or excluded so I can decide before pushing.
```

## Turn 2 | Gemini 4 Neon (Medium) — `2026-11-29 22:20:31 +03:00`

```text
Is there a reasonfor the Form input? There were no requirements in the assignment.md and I don't think it is intuitive. If there is no rationale please remove it. Also, the shortcuts explanation under the calculator is unneccesary, remove it.
```

## Turn 3 | GPT-6.2 Sol (High) — `2026-11-29 22:32:06 +03:00`

```text
Here is a software engineering task for a job I applied. The assignment.md is the untouched task. It is the ground truth. I used Gemini 4 Neon to build it. Can you do a code review on it?
```

## Turn 4 | GPT-6.2 Sol (High) — `2026-11-29 22:40:53 +03:00`

```text
Nice findings, I agree with them all. Let's fix them. Also please fill in the prompt history as well. You can use Chrome in debug mode to check the mobile layout.
```
