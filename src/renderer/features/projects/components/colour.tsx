import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  ProjectGlyph,
  ProjectTile as Tile,
  SWATCHES,
  type Swatch,
} from '@renderer/components';
import { SWATCH_HEX, swatchOf } from '@renderer/shared/lib/workspace/colors';

// A project's colour: stored as #rrggbb (`projects.update` takes only that), picked from the six
// swatches, as a workspace's is (`shared/lib/workspace/colors.ts`).

export const swatchName = (swatch: Swatch) => swatch[0].toUpperCase() + swatch.slice(1);

/** The swatches as radio items with their folder: the "…" menu's Change colour ›, and the tile's. */
export function ColourItems({
  color,
  onChange,
}: {
  /** the project's stored colour; drawn as its nearest swatch */
  color: string | null;
  onChange: (hex: string) => void;
}) {
  return (
    <DropdownMenuRadioGroup
      value={swatchOf(color)}
      onValueChange={(swatch: string) => onChange(SWATCH_HEX[swatch as Swatch])}
    >
      {SWATCHES.map((swatch) => (
        <DropdownMenuRadioItem key={swatch} value={swatch} icon={<ProjectGlyph color={swatch} />}>
          {swatchName(swatch)}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

/**
 * The project's tile (`ProjectTile`: its folder in its colour on a tint of it), opening the
 * swatches: the top of its page, and of New project. `disabled` (a synced project) draws it alone.
 */
export function ProjectColourTile({
  color,
  disabled,
  onChange,
}: {
  color: string | null;
  disabled?: boolean;
  onChange: (hex: string) => void;
}) {
  if (disabled) return <Tile color={color} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Tile color={color} render={<button type="button" aria-label="Change colour" />} />}
      />
      <DropdownMenuContent align="start">
        <ColourItems color={color} onChange={onChange} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
