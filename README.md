# Golf Kit

A golf practice app for iPhone that works without internet. Everything stays on the phone.

- **Plan:** a 45-minute simulator or range session, or a course plan, built by fixed rules from the latest shot data
- **Shots:** imports Trackman PDF reports, or typed averages
- **Swings:** video library with slow motion, frame steps and drawing. Body and club head tracking on the phone measures the swing, compares it with good players, and makes a coach video and a one-page report. Two camera angles: behind the ball and facing the ball
- **Tracer:** finds the ball, the strike and the early flight by itself in a tripod video, works out the rest from the flight of a real ball, and draws a tapering line in time with it
- **Tempo:** a metronome set in beats a minute or seconds apart
- **Save to vault:** makes Obsidian notes and hands them to the iPhone share list, only when you tap the button

## Install on iPhone
1. Open the app address in Safari.
2. Tap Share, then Add to Home Screen.
3. Open Golf Kit from its icon while online and wait for Settings to say "Ready to use without internet".

Body tracking is a separate 24 MB download, kept across versions. It uses [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0, see `vendor/pose/LICENSE`).

There is no build step and no server. When a file changes, raise `VERSION` in `sw.js`.
PDF reading uses [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0, see `vendor/pdfjs-LICENSE`).
