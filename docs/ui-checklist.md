# Match centre manual QA checklist

Use a narrow phone, tablet and desktop viewport. Check both a fresh signed-out session and a signed-in fan account. Record browser, viewport and any issue observed.

## Responsive layout

- [ ] At 320–375 px, match header, score, innings controls, ball feed and scorecard fit without horizontal scrolling or clipped controls.
- [ ] At tablet and desktop widths, content remains readable and aligned; resize between widths and confirm no overlap or lost state.
- [ ] Long names, large scores and empty/loading/error states remain understandable and usable.
- [ ] Rotate a phone and verify the layout adapts without needing a reload.

## Keyboard

- [ ] Tab through the page in a logical order; focus is visible and never trapped.
- [ ] Activate innings, filters, navigation, dialogs and expandable sections with Enter or Space as appropriate.
- [ ] Sign-in/register form fields, validation, submit and close actions work without a pointer.
- [ ] If chat retry is shown, reach and activate it by keyboard; confirm the draft remains available.

## Screen reader

- [ ] Check page landmarks, headings, form labels, button names and error messages with a screen reader.
- [ ] Confirm score and innings updates are announced usefully without repeatedly reading the entire page.
- [ ] Verify live feed changes and reconnect status are announced when relevant, with no noisy announcement loop.
- [ ] Confirm dialogs announce their title and return focus sensibly when closed.

## Authentication and access

- [ ] Signed out: public match data is visible; protected prediction and chat actions clearly prompt for sign-in.
- [ ] Register a fan and sign in; confirm the signed-in state is clear and protected actions become available.
- [ ] Submit invalid credentials and invalid form values; confirm clear errors and preserved input where appropriate.
- [ ] Sign out and reload; protected UI returns to the signed-out state and cannot submit using stale UI.

## Live updates and reconnect

- [ ] While the match is running, confirm score, ball feed and innings scorecard advance together.
- [ ] Change innings and boundary/wicket filters during play; confirm displayed results match the selected controls and updates continue.
- [ ] Briefly disconnect the network, then restore it; confirm reconnect feedback, recovery of missed balls in order, and continued live updates without duplicates.
- [ ] Reload during play and confirm the page recovers current match data and resumes updates.
- [ ] Leave the connection offline long enough to see any error or retry state; restore service and verify recovery.

## Voice Ask

- [ ] When browser speech recognition is supported, activate voice Ask, speak a question, and confirm recognized words appear and can be submitted.
- [ ] Confirm voice Ask includes interim recognition text and joins spoken segments with readable spacing.
- [ ] When speech recognition is unavailable or permission is denied, confirm the text Ask path remains usable and a clear, friendly explanation is shown.
- [ ] Check microphone unavailable, no-speech and network-error cases; confirm each gives useful feedback and text Ask still works.
- [ ] Test English (India), English (US) and English (UK). Check a spoken score, refusal and run rate against the displayed text.
- [ ] Stop listening, edit the draft and verify a single Ask request only after sending.
- [ ] Test Read aloud, Stop reading and optional automatic playback. Confirm that switching to chat, hiding the page and opening sign-in stop speech.
- [ ] Check that an answer arriving after leaving Ask stays silent.
