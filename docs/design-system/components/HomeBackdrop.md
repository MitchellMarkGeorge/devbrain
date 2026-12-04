# HomeBackdrop

Home's background (README "Home"): a soft light behind the page that follows the time of day. It wraps Home's `PageContent` and fills the page under the title bar; the light stays put while the column scrolls. It takes `now`, the page's clock to the minute, and is decoration only: it is hidden from assistive technology and never in the pointer's way.

- **Two lights,** each an ellipse centred on the page's top edge, its colour fading to nothing 70% of the way out:
  - **The sun** crosses the page from 5% of its width at 5 AM to 95% at 10 PM. It is half the page wide either side of its centre, widening to three quarters in the afternoon, and reaches half way down the page.
  - **The sky** sits behind it, centred, 90% of the page's width either side.
- **Through the day** the lights pass through these points, and are drawn in between them in proportion, so nothing cuts at noon or 6 PM when the greeting changes:

  | Time           | Sun                                 | Sky                    |
  | -------------- | ----------------------------------- | ---------------------- |
  | Midnight, 5 AM | none                                | `swatch-indigo` at 10% |
  | 7 AM           | `swatch-amber` at 18%               | `swatch-pink` at 10%   |
  | 10 AM          | `swatch-amber` at 16%               | `swatch-pink` at 8%    |
  | 11:30 AM       | `swatch-amber` at 5%                | `swatch-pink` at 6%    |
  | 12:30 PM       | `swatch-blue` at 6%                 | `swatch-blue` at 5%    |
  | 1:30 PM, 4 PM  | `swatch-blue` at 16%, at its widest | `swatch-blue` at 5%    |
  | 7 PM           | `swatch-red` at 16%                 | `swatch-indigo` at 14% |
  | 9 PM           | `swatch-red` at 10%                 | `swatch-indigo` at 14% |
  | 10:30 PM       | none                                | `swatch-indigo` at 10% |

- **Colours meet around the colour wheel** (mixed in oklch), so blue reaches red through purple and two colours never meet in grey. Amber and blue are the exception: the morning's light fades almost out before the afternoon's comes up, so the page is at its plainest around noon.
- **The light theme** draws both lights at 2.25 times these strengths: a tint that shows on the dark page all but disappears on white.
- **Motion:** the sun and the sky drift about 5% of the page's width, in opposite directions, and their strength varies by 15% either way; one pass takes 16 seconds, eased, there and back. Each light is a pseudo-element on its own layer, moved and faded without being painted again. Under reduced motion they are still.
- **The clock** moves the light once a minute, with the page's countdowns.

The points of the day are in `daylight.ts` (`daylightAt`), beside the component.

**Base UI:** No Base UI part: one `div` around the page's content, the two lights its `::before` (the sky) and `::after` (the sun).
