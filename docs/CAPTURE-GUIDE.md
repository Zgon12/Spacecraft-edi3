# SpaceCraft — Room video capture guide

Use this checklist before uploading a walkthrough video for 3D reconstruction.

- Lights on. Open curtains. Avoid sunset glare.
- Move slowly. About one step per second.
- Point at walls and corners, not only the floor.
- Overlap: each moment of video should still see something from the previous moment.
- Include the floor and the tops of walls if you can, without jumping the camera.
- One room only. Close the door so the hallway is not in the model.
- Put a tape measure or a known object in frame if you will click two points later. Also type the real measurement in the app (example: 4.20 m).
- 45–90 seconds is enough. A 10-minute video will be slow and will not be better.

**Common failures**

- Spinning too fast
- Dark or blurry video
- Plain white walls with no edges or furniture (few features for COLMAP)

**If reconstruction fails**

- Refilm slower
- Increase frame extraction rate (`fps=3` in FFmpeg)
- Add temporary visual texture (posters, furniture edges) in the room

Full pipeline details: [PRE-BUILD.md](./PRE-BUILD.md) (Phase 3).
