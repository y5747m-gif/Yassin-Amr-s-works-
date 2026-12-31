# Kinetiq Clip

An original mobile video editor (web app packaged for Android with Capacitor).
Arabic (Egyptian dialect) by default, with English. Dark UI. Core features are free, with no watermark and no forced login.

## Run

    npm install
    npm run dev        # http://localhost:5173
    npm test           # unit tests for the editing logic
    npm run build      # typecheck + production build into dist/

## Android

    npm run build && npx cap add android && npx cap sync android

The GitHub Actions workflow `.github/workflows/clip-studio-apk.yml` builds `app-debug.apk`.

## What is implemented

- Home: new project, aspect-ratio starters, My Projects with thumbnails, duration and date, search, rename, duplicate, delete, recovery of an unsaved project.
- Autosave to IndexedDB after every change (500 ms debounce). Undo/redo (100 steps).
- Editor: top bar (back, undo, redo, aspect, export), preview with play/pause, fullscreen, safe-zone guides.
- Timeline: main video, overlay tracks (added automatically when a clip overlaps), text, audio. Drag to move, trim by edges, snapping (playhead, clip edges, markers), zoom by buttons or pinch, markers, lock/mute/hide and reorder tracks.
- Editing: import video/image/audio from gallery, files or camera; split; delete; duplicate; replace (keeps edits); freeze frame; extract audio; crop; rotate; flip; position; scale; opacity; fade in/out; volume; speed 0.1x–100x (pitch kept).
- Background: colour, blurred copy of the video, or image. Aspect ratios 9:16, 16:9, 1:1, 4:5, 3:4, original.
- Filters: vivid, warm, cool, B&W, vintage, cinematic, with intensity. Adjustments: brightness, contrast, saturation.
- Text: multi-line, size, colour, background, alignment, bold.
- Export: real-time MediaRecorder, 480p/720p/1080p/2K/4K, 24/30/60 fps, three quality levels, MP4 (or WebM where MP4 recording is unavailable), no watermark. Share through the system sheet, or save the file.

## Not implemented yet (requested, not built)

Transitions; keyframes and graph editor; curve speed presets, reverse, slow-motion interpolation; LUT import; masks; stickers, GIFs and shapes; blend modes; voice recording, text-to-speech, voice changer, equalizer, ducking, beat markers; auto captions and SRT; AI tools (background removal, chroma key, auto cut, stabilisation, upscaling, tracking, voice cloning); templates library; cloud backup; GIF and MP3 export; background export with notifications; tutorials; tablet keyboard shortcuts beyond Space/Delete/Ctrl+Z/Y/Esc; split-screen.
