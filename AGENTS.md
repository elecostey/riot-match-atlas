# Match Atlas — AGENTS.md

## Development Workflow

- Discuss significant architectural changes before implementation.
- When asked to discuss or plan, do not edit files until explicitly approved.
- Break large tasks into small, reviewable steps and keep the application functional after each step.
- Do not proceed to the next agreed step without approval.
- Critically evaluate suggestions and explain trade-offs rather than blindly agreeing.
- Avoid unrelated changes outside the agreed scope.

## Architecture

- Organize frontend code by feature and keep feature-specific JavaScript and CSS together.
- Maintain clear separation of concerns and separate business logic from UI rendering.
- Maintain a single source of truth for shared state and filters. Preserve intentional differences in how filters affect each feature.
- Keep entry-point files focused on initialization and orchestration.
- Prefer simple, maintainable solutions over unnecessary abstractions.
- Do not introduce new dependencies or frameworks without approval.

## Code Readability and Documentation

- Use descriptive names and readable implementations.
- Every new JavaScript and Python file must start with a short, multiline explanation in plain language. Use a comment in JavaScript and a module docstring in Python.
- Name the specific rules, calculations, or controls handled in the file. Use names from the app so readers can quickly find where to make a change.
- When related files work together, say which file does the calculation and which file shows or uses the result.
- Keep comment lines short enough to read without horizontal scrolling.
- Update header comments whenever a file's responsibilities change.
- Comment complex business logic, calculations, and non-obvious decisions.
- Avoid comments that merely repeat what the code does.

## Refactoring and Testing

- Establish regression tests for affected behavior before refactoring.
- Confirm that the tests pass before and after refactoring.
- Preserve existing behavior, calculations, and cross-feature interactions unless a change is explicitly approved.
- Add relevant tests for new functionality and bug fixes.
- Integrate appropriate new tests into the existing CI workflow.
- Never weaken tests merely to make an implementation pass.

## Communication

After implementation, summarize:

- What changed and why.
- Important architectural decisions.
- Tests executed and their results.
- Known limitations and unverified functionality.


## Design Fidelity & Visual Implementation

When the user provides a screenshot, mockup, artwork or visual reference, treat it as the source of truth for the requested design, not as inspiration.

- Aim for pixel-perfect reproduction of the provided reference.
- Preserve the exact layout, proportions, spacing, alignment, typography, colors, gradients, borders, border radii, shadows, icons and decorative elements.
- Do not simplify, reinterpret, redesign or introduce creative alternatives unless explicitly requested.
- Use the provided artwork and assets directly. Do not substitute them with generic icons, CSS approximations or alternative assets.
- When modifying an existing design, change only the explicitly requested elements. Preserve all unrelated styling, layout and functionality.
- Reuse existing design tokens and components where they match the reference. Do not let existing component defaults override the requested appearance.
- Maintain responsive behavior without unnecessarily altering the intended visual design.

### Mandatory Visual Verification

- After implementation, render the actual page in a browser and capture a screenshot at the same viewport dimensions as the reference, whenever possible.
- Compare the implementation against the provided reference, paying particular attention to dimensions, spacing, alignment, typography, colors and visual hierarchy.
- Correct visual discrepancies and repeat the verification until the implementation closely matches the reference.
- Do not consider a visual implementation complete solely because the code compiles or functional tests pass.
- If visual verification is unavailable or exact reproduction is technically impossible, explicitly report the limitation and any remaining differences.

## Visual Design Consistency

Senna Lab has an established visual identity built around dark navy backgrounds, champagne-gold accents, subtle ambient lighting, metallic outline icons and elegant geometric decorations.

Preserve this visual language across all pages and components. Avoid generic UI styling, unnecessary decorations, excessive gradients, inconsistent border radii or alternative design conventions.

Creativity is encouraged only when the user explicitly requests design exploration. Otherwise, prioritize visual fidelity and consistency over creative interpretation.