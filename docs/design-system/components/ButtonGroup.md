# ButtonGroup

Buttons joined into one capsule on the control surface: the group draws the fill, edge and shadow once, and its controls sit on it with no surface of their own, parted by a hairline of `control-edge`. A control pointed at, or whose menu is open, takes `control-fill-hover`; pressed, `control-fill-pressed`.

- Use for a list toolbar's filter chip (its value and its ×), the calendar stepper (← Today →) and the Settings split button ("Export as JSON ▾"). Do not group unrelated actions.
- **Its controls are the children with a `data-slot`** (`Button`, `Input`), as in shadcn: inner corners are squared by "a slotted control after another" and "a slotted control with another after it", never by `:first-child` or `:last-child`. A menu or popover trigger mounts unslotted parts (focus guards) beside itself while it is open, and a rule by position would round the trigger's corners again.
- The hairline is the left border of each control after the first.
- The focused control is raised (`z-index`) so its ring is drawn over its neighbours.

**Base UI:** No Base UI part needed: a `div` with `role="group"` around Base UI `Button`s. For a split button, the chevron is a `Menu.Trigger` with `render={<Button />}`.

**Motion:** a control's fill fades in 100ms on hover; a grouped control doesn't shrink when pressed, so the group stays one shape. Under reduced motion the fill changes at once (story `ReducedMotion`).
