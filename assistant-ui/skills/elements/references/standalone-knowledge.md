# Knowledge and media elements

Props-driven elements for search results, citations, documents, images and maps. Shared rules are in [standalone-elements.md](./standalone-elements.md).

URLs here usually come from a model or a tool. The elements drop unsafe links and do not load a remote image until its origin is allowed. Pass `imageOrigins={["https://cdn.example.com"]}` with full origins, or `["*"]` for every http and https origin. Same-page paths, `data:image/` and `blob:` URLs always load.

Contents: [Search and citations](#search-and-citations), [Documents and memory](#documents-and-memory), [Images](#images), [Maps](#maps)

## Search and citations

### `elements-web-search`

```tsx
import { WebSearch } from "@/components/assistant-ui/elements/web-search";

<WebSearch
  query="tailwind v4 container queries"
  results={[{ title: "Container queries", domain: "tailwindcss.com" }]}
  visibleResults={1}
  searching={false}
  cycle={0}
/>;
```

Results carry a `domain`, not a URL, and are not links. Use `elements-sources` for links.

### `elements-sources`

```tsx
import { Sources } from "@/components/assistant-ui/elements/sources";

<Sources
  sources={[
    {
      title: "Container queries",
      url: "https://tailwindcss.com/docs",
      snippet: "Style by container size.",
    },
  ]}
  open={isOpen}
  onOpenChange={setIsOpen}
/>;
```

One collapsible list of all sources; `layout="list"` replaces the card grid. The `sources` item exports a component with the same name that draws one message part.

### `elements-inline-citation`

```tsx
import {
  Citation,
  InlineCitation,
} from "@/components/assistant-ui/elements/inline-citation";

<InlineCitation>
  Container queries ship in core
  <Citation
    index={0}
    source={{
      title: "Container queries",
      snippet: "Built in.",
      url: "https://tailwindcss.com",
    }}
  />
  .
</InlineCitation>;
```

`index` is zero-based and the marker shows `index + 1`. This item uses `@base-ui/react` in both flavors.

### `elements-link-preview`

```tsx
import { LinkPreview } from "@/components/assistant-ui/elements/link-preview";

<LinkPreview
  href="https://example.com/post"
  title="Release notes"
  description="What changed this week."
  image="https://cdn.example.com/cover.png"
  imageOrigins={["https://cdn.example.com"]}
/>;
```

It does not fetch metadata; look the page up on your server and pass the fields.

### `elements-retrieval-chunks`

```tsx
import { RetrievalChunks } from "@/components/assistant-ui/elements/retrieval-chunks";

<RetrievalChunks
  query="refund window"
  chunks={[
    {
      id: "c1",
      source: "policy.md",
      locator: "§ 4",
      score: 0.92,
      text: "Refunds within 30 days.",
    },
  ]}
  visibleCount={1}
  searching={false}
/>;
```

## Documents and memory

### `elements-document-reference`

```tsx
import { DocumentReference } from "@/components/assistant-ui/elements/document-reference";

<DocumentReference
  title="Service agreement"
  pages={24}
  anchors={[{ page: 7, quote: "Either party may terminate" }]}
  activePage={7}
  onJump={openPage}
/>;
```

### `elements-memory-chips`

```tsx
import { MemoryChips } from "@/components/assistant-ui/elements/memory-chips";

<MemoryChips
  chips={[{ id: "m1", text: "Prefers metric units", change: "added" }]}
  onForget={forget}
/>;
```

`change` is `"added"`, `"updated"` or `"existing"`.

### `elements-research-report`

```tsx
import { ResearchReport } from "@/components/assistant-ui/elements/research-report";

<ResearchReport
  title="Battery market"
  sections={[
    { id: "s1", heading: "Suppliers", state: "writing", sources: 4 },
    { id: "s2", heading: "Pricing", state: "pending", sources: 0 },
  ]}
  sourcesRead={11}
/>;
```

`sourcesRead` is the header total and is not computed from the sections.

## Images

### `elements-image-generation`

```tsx
import { ImageGeneration } from "@/components/assistant-ui/elements/image-generation";

<ImageGeneration prompt="A lighthouse at dusk" generating={generating} />;
```

A placeholder frame: it has no `src` prop and never shows your image. For a generated image in a message use the `image` item, which handles the running state.

### `elements-image-gallery`

```tsx
import { ImageGallery } from "@/components/assistant-ui/elements/image-gallery";

<ImageGallery
  images={[
    {
      id: "1",
      src: "https://cdn.example.com/1.png",
      alt: "Front view",
    },
  ]}
  imageOrigins={["https://cdn.example.com"]}
/>;
```

Tiles beyond `maxVisible` (default 6) collapse into a count. An image from an origin that is not allowed shows a placeholder and loads when the user opens it.

## Maps

### `elements-geo-map`

```tsx
import { GeoMap } from "@/components/assistant-ui/elements/geo-map";

<GeoMap
  places={[{ id: "sf", lat: 37.7749, lng: -122.4194, label: "San Francisco" }]}
/>;
```

A real map drawn with Leaflet and OpenStreetMap tiles. Set `tileUrl` and `attribution` for your own tile provider. `attribution` is rendered as HTML, so never pass model output there.

### `elements-map-answer`

```tsx
import { MapAnswer } from "@/components/assistant-ui/elements/map-answer";

<MapAnswer
  pins={[
    { id: "a", label: "Hotel", detail: "0.4 km", x: 30, y: 40 },
    { id: "b", label: "Museum", detail: "1.1 km", x: 70, y: 55 },
  ]}
  activeId={activeId}
  route
  onSelect={setActiveId}
/>;
```

A stylized sketch. `x` and `y` are percentages of the frame, not coordinates. Use `elements-geo-map` when you have latitude and longitude.
