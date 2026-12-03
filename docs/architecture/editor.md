# Editor (`packages/editor`)

> **Load when**: `@pi-dash/editor`, Plate.js, `PlateEditor`, `PlateRenderer`, `RichTextEditor`, editor image upload, rich text.
> **Related**: `file-uploads.md`

Plate.js rich text with two presets.

## Full preset

`PlateEditor` and `PlateRenderer`, used by event updates and feedback.

- The renderer uses Plate's static rendering with the `*-base-kit.tsx` plugins and `*-node-static.tsx` components, so a feed of feedback or updates mounts no Slate editor per item. A node type the editor can produce needs a base kit and static component too, or the renderer shows it as a plain block. Keep static components visually in step with their editor twins.
- The static toggle keeps its collapse state in the static editor's plugin options, which is why the renderer passes `optionsStoreFactory: createZustandStore`.
- The renderer does not normalise values, so blockquotes saved before Plate 53 (text directly inside, not paragraphs) still render.
- Feedback writes and the renderer share the structural checks in `@pi-dash/shared/plate-content`; the document preset's narrower validator does not fit here. Invalid stored content shows a local fallback, and a per-content error boundary contains render failures.

## Rich text (document) preset

`RichTextEditor` and `RichTextRenderer`, a form field without a save button, wrapped in the web as `RichTextField` and `RichText`. Resolution text uses it ([resolutions](governance-resolutions.md#text)). It offers only what a signed PDF draws faithfully; its format and checks are `@pi-dash/shared/rich-text`, which the server applies to what the editor sends.

- The Insert, Turn into and slash menus list only blocks whose plugin the editor has, so the preset decides what they offer.
- `DocumentTablePlugin` keeps tables printable: merged cells must share a row ([why](pdf.md#rich-text)), and pasted colours and borders are dropped.
- The editor keeps to the server's nesting limits, moving a list item pasted or tabbed too deep up a level.
- It only parses the JSON it is given, so a value the server would refuse shows as the field's error rather than breaking the page.

## Images

The package validates image files itself; transport belongs to the caller through `onImageUpload`. The web adapters in `apps/web/src/components/editor/` upload through a presigned URL and hold `entityId`. Consumers lazy-load the adapters with `React.lazy`.
