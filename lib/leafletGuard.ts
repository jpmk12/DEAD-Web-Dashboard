// Leaflet 1.9 schedules `_onZoomTransitionEnd` on a bare 250-ms setTimeout
// when a zoom animates. If the map is removed inside that window (a tab or
// a level that unmounts its map while a fit / fly is still animating), the
// callback runs on a map with no panes and throws "Cannot read properties of
// undefined (reading '_leaflet_pos')" — an uncaught page error. Clearing the
// animation flag before `remove()` makes the late callback a no-op (it
// returns at once when `_animatingZoom` is false). Installed once per page,
// by every module that renders a Leaflet map.
import L from "leaflet";

type Guarded = L.Map & { _animatingZoom?: boolean; __deadRemoveGuard?: true };

export function installLeafletGuard(): void {
  const proto = L.Map.prototype as unknown as Guarded & { remove: () => L.Map };
  if (proto.__deadRemoveGuard) return;
  const remove = proto.remove;
  proto.remove = function (this: Guarded) {
    this._animatingZoom = false;
    try { this.stop(); } catch { /* a map half torn down can refuse stop() */ }
    return remove.call(this);
  };
  proto.__deadRemoveGuard = true;
}

installLeafletGuard();
