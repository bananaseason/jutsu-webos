// Public focus API (stable; screens rely on it):
//  - <FocusZone onEdge={(dir, fromId) => NavTarget}>: called at a zone edge before geometry, for any direction the zone could
//    not satisfy inside itself (Home uses it to pick the next row on Up/Down). Return a node id, {zone} or undefined.
//  - NavSpec / `nav` on a Focusable: explicit neighbours, win over geometry.
//  - An explicit target (nav or onEdge, id or zone) drops the vertical anchor x: the next Up/Down measures from the
//    landing node, not from where the chain started.
//  - Up/Down only consider candidates wholly above/below the source box (tiles of different heights never share a line);
//    cards are measured by their `.card-media` / `.ep-media` box, not the title lines.
//  - engine.focus(id, { pointer: true }) (hover, click) never scrolls a Row/Page/Grid; key moves always reveal.
export { engine, FocusEngine } from "./engine";
export type { FocusSnapshot, NavKey, NavSpec, NavTarget, NodeSpec, Scroller, ZoneSpec } from "./engine";
export type { Candidate, Dir, Rect } from "./geometry";
export { FocusScope, FocusZone, Focusable, useFocusable, useFocusedId, useIsFocused, useUid } from "./react";
export type { FocusableOptions, FocusableProps, FocusZoneProps, FocusScopeProps } from "./react";
