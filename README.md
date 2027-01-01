# CueSpot

Turns a snooker, nine-ball or ten-ball broadcast into a 2D or 3D table, from a YouTube link as it plays, from any other video on your screen, or from a screenshot. No AI model, no dependencies, nothing uploaded.

## From a YouTube link

1. Run `python -m http.server 8123 --bind 127.0.0.1` in this folder and open http://localhost:8123 in Chrome or Edge on a computer. (YouTube does not play inside a page opened as a file.)
2. Paste the link, choose **Play and map**, then allow the browser to share this tab.

A web page may not read an embedded YouTube video directly, so the page captures its own tab, cropped to the player. The picture is used in the page and then discarded; nothing is recorded or sent. Videos whose owner has blocked embedding cannot be used.

After a first full look at the table, only the parts of the picture that changed are looked at again, which usually takes well under a tenth of a second. Everything is checked once more when the balls come to rest.

Balls move on the table as they roll on screen, except while the broadcast shows another camera. A ball struck so hard that it is only a smear in the picture is still followed. Close-ups and other cameras are ignored, balls hidden by a player stay where they were last seen (faded), and the positions calibrate themselves whenever a full rack is shown. Keep the tab in front.

Use the **Pause** button below the video, or the space bar: YouTube then leaves its big play button off the picture, as long as the pointer is not over the player. When you pause by clicking the video, YouTube's play button and progress bar are recognised at whatever size they have and are not taken for balls. Everything they leave visible is still read, also through the button's dark disc, and a ball behind them keeps its last position. If you jump to another moment while paused, a ball right behind the button's symbol may stay at its old place until you play on.

The table position is worked out once per video and then stays fixed, because the main camera does not move. If the outline is off, drag its four corners over the video (or focus one and use the arrow keys; Shift moves further). Pausing makes this easier. Corners set by hand are kept until you open another link or choose **Find table again**. If no table is found, choose **Set corners by hand**.

**Stop tracking** leaves the video playing and keeps the last positions on the table. **Start tracking** reads the balls afresh, with the table position it already had, and the browser does not ask to share the tab again.

**Show table lines / Hide table lines** turns the table lines and ball rings on or off. The table lines stay until you hide them, even while another camera is showing; only the ball rings go away then. Over a video this needs Chrome or Edge 132 or newer, which can capture the player without the lines on top.

## From any other video

1. Start the match in another tab or window: Twitch, a broadcaster's own site, a video player on your computer.
2. Choose **Share any video**, pick that tab or window and allow it. Its picture then shows on this page, and its sound keeps coming from where it plays.

The whole table must be in view from the main camera. The page finds it in the shared picture and enlarges that part, so menus, chat and adverts around the player do no harm; a large player still gives more exact positions. After scrolling, resizing or going full screen the table is found again within seconds, or at once with **Find table again**. Pause and play in the other tab.

Keep this page in front and do not minimise the other window, or its picture stops. Services that protect their video, as many paid ones do, share only a black picture and cannot be mapped.

## A larger table

Drag the divider between the video and the table to give either one more room, or focus it and use the left and right arrow keys. A double-click puts it back. The 2D and 3D views each remember their own place. The video keeps at least 400 pixels.

**Enlarge table** gives the 2D or 3D table the full width of the page. In 2D it then lies on its side, baulk end on the left. The video keeps playing and is still read in a small player that floats over the page and stays in view as you scroll. Drag its top bar to move it and its lower corners to resize it, or focus the bar and use the arrow keys and + and -. It cannot be made narrower than 400 pixels, because balls start to be missed below that. **Normal size** puts everything back.

## Nine-ball and ten-ball

Choose **9 & 10-ball** at the top of the page. Everything works as for snooker, with a nine-foot pool table, the balls 1 to 10 and a cue ball with red spots. There is nothing to set for ten-ball: the 10 shows when it is on the table. While a player leans over the table nothing is read, because clothes can look like balls: the map keeps the balls as they were when all of the table was last in view, and catches up when the player steps away. A hand or cue alone does not stop it. The page has to know the game beforehand, because the table and balls have other sizes, so switching loads it afresh.

- It was made with World Nineball Tour, Predator Pro Billiard Series and older Matchroom broadcasts: grey or light blue cloth and a camera behind one end of the table. Three ball sets are known: the one made for television (pink 4, purple 5, black 9 with a yellow stripe), the usual one (purple 4, orange 5, white 9) and one with a pink 4 and an orange 5. Which one is in play is told by the orange ball, so the 4 may be called 5 until the 5 has been seen once. The 10 is known as a white ball with a dark blue stripe, and was only seen on light blue cloth. A camera that pans and zooms with the play, as in some older videos, is not followed well.
- Balls that touch or partly hide each other are judged together. The middle ball of a rack may still get a wrong number.
- Two cameras are read: the main one behind the table and the one straight above it. The page switches between them by itself and keeps the table the same way round. Close-ups and other cameras are ignored, and the last positions stay. In the view from above an orange and a brown ball can be mixed up until the main camera has been on.
- There is no calibration from a rack. The table is placed by its cushions, pockets and the white line across the head end.
- In 3D the view turns to the lowest number left, which is the ball to hit next. The numbers always face you, because the video does not show how a ball has turned.
- The red 3 and the pink 4 are told apart by comparing them, as their colours differ from one broadcast to the next. With only one of them on the table from the start, it may get the other's number.
- The 9 can look like the 8 when only its black side faces the camera, and a black sleeve or glove over the table can look like the 8 for a moment.

## In 3D

Choose **3D** above the table to stand behind the cue ball, as in a snooker simulator. The balls are the same ones as in 2D and move as they are found in the video. The view stays put during a shot, and moves behind the cue ball once every ball has lain still for a second and a half.

- Drag to look around, scroll or pinch to zoom, or use the arrow keys and + and -.
- Click a ball to line it up. After each shot the view turns to face the reds again, or the nearest colour once they are gone.
- **Whole table** shows it all from the baulk end.

Balls are moved, added and recoloured in 2D. The rails, pockets and lights are drawn from standard sizes, not taken from the video.

## From a screenshot

Open, drop or paste a full, uncropped frame from the main camera. This also works by opening `index.html` directly.

1. Check the four corner handles. They belong where the edges (noses) of the cushions would meet, not on the pockets. The yellow lines show where the baulk line, D and spots should be; if they land on the real ones, the corners are right.
2. Fix any mistakes by dragging balls, changing their colour, or adding and removing them.
3. Save the table as an image, or the positions in millimetres as JSON.

## How it works

- `src/camera.js` works out the camera from the corners and the known table size, and places each ball at its real height above the cloth.
- `src/detect.js` finds the table, using the side cushions, far cushion and baulk line to work out where the near cushion must be, then models the cloth colour, then looks for discs of the size a ball should be at each spot. Clustered reds are fitted together. A green ball the same colour as the cloth is found by its reflection and shading.
- `src/detect9.js` finds the table and the balls in nine-ball and ten-ball. The cloth may be grey, so it is found as one even area whose edges and pockets fit a pool table, and each ball is recognised by its colour.
- `src/button.js` takes YouTube's play or pause button and progress bar off the picture as far as possible, and marks what they hide.
- `src/tracker.js` rejects other camera views and turns many looks at the table into one steady set of balls. `src/worker.js` runs it in the background.
- `src/video.js` plays the YouTube link and captures the player, or shows the tab or window that is shared.
- `src/motion.js` makes the balls roll steadily between looks. The table is shown a fraction of a second after the video, so that each ball can follow a smooth line through the looks before and after it.
- `src/table3d.js` draws the table in 3D with WebGL. The table is modelled on the Strachan ones used at tournaments.
- `src/demo.js` draws synthetic frames for the example button and the test.

## Calibrating positions

1. Open a picture taken just after the referee has set up the balls, before the break.
2. Choose **Calibrate from rack**. It uses the six colours on their spots and the 15 reds in the standard triangle. If the reds have been broken up it uses the colours alone, which is less exact; at least five must fit, and one that has moved is left out.
3. Open later pictures from the same broadcast. The calibration stays on until you clear it or reload the page. If a player hides an edge of the table, the edge is taken from the rack picture.

Clear it before switching to another broadcast.

## Tests

- `node test/real.js` scores detection on the real broadcast stills in `screenshots/`, against `labels.json` (ball centres in pixels, labelled by eye). Add `tune`, `check`, `fresh` or `cushion` or `rack` to run one group.
- `node test/table.js` checks that the table is found in the same place in small or dark pictures and when a player or caption covers part of it.
- `node test/calibration.js` calibrates on one still and measures how far colours are from their spots in others from the same broadcast.
- `node test/video.js` checks that frames in a row become one steady table.
- `node test/nineball.js` checks the nine-ball and ten-ball version on synthetic frames.
- `node test/motion.js` checks that rolling balls move evenly on the page.
- `node test/accuracy.js` measures position error in millimetres on synthetic frames, where the truth is known exactly.

| Stills | Balls right | False balls | Wrong colour |
|---|---|---|---|
| Used for tuning (6) | 118 of 118 | 0 | 0 |
| Guided later fixes (5) | 71 of 72 | 2 | 0 |
| Scored once, after freezing the detector (4) | 68 of 70 | 0 | 0 |
| Balls on the near cushion, used to fix that case (4) | 50 of 50 | 0 | 0 |
| Full racks and later moments, used to fix the green and the front red (6) | 116 of 117 | 1 | 0 |

The labels of the last group started as the detector's own positions, corrected by eye, so they check which balls are found, not how exactly.

The detector has changed since that freeze (67 of 70 then), so those stills are no longer unseen. If you change the detector after looking at the "fresh" stills, add new ones to get an unbiased score.

The stills are frames from copyrighted broadcasts, kept for local testing only. `.gitignore` leaves them out; do not publish them.

Known gaps: balls partly hidden by a player or cue, and black or red balls right beside a player.
