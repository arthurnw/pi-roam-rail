# Unified Rail

A single unified, extensible side rail and mobile swipe drawer rendered identically across every Pi Roam app (Coding, Coordinator, Home, Plugins, Settings, and workspace views).

## Features

- Replaces `pi.coding`'s `RailView` component token so Coding and every other app render the same rail.
- Collapsible, resizable desktop sidebar on non-Coding apps + matching iOS-safe mobile swipeable drawer everywhere.
- Single shared workspace/project/session tree with right-side carets, flush-aligned nested rows, persistent 3-state fold memory, active highlight, `+ New`, row menus, and Coding's bottom rail footer.
- Typed registries in `anw-rail/contract.web`:
  - `RailModes`: register top segmented modes (e.g. `Coordinators | All`).
  - `RailRowCustomizers` & `RailRowActions`: customize leading icons/avatars, target app, auto-expand behavior, styling, and row menu actions by workspace kind.
  - `RailAppOverrides`: register a custom sidebar view or opt out for specific apps.
