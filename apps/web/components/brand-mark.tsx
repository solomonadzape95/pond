type Props = {
  size?: number;
  className?: string;
};

/**
 * The pond monogram: OpenCode's p and d glyphs, with d shifted 18 units right
 * so the bowls share a middle stroke. Nonzero winding keeps that overlap solid
 * while both counters stay open.
 */
export const BrandMark = ({ size = 18, className }: Props) => (
  <svg
    viewBox="0 0 42 42"
    width={size}
    height={size}
    fill="currentColor"
    shapeRendering="crispEdges"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    <path
      fillRule="nonzero"
      d="M6 30H18V12H6V30ZM24 36H6V42H0V6H24V36ZM36 12H24V30H36V12ZM42 36H18V6H36V0H42V36Z"
    />
  </svg>
);
