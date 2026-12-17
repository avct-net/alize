import React from "react";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "../theme/ThemeProvider";

export const ALIZE_LOGO_VIEWBOX = "0 0 104.14 91.87";
export const ALIZE_LOGO_ASPECT_RATIO = 104.14 / 91.87;

export const ALIZE_LOGO_WING_PATH =
  "M 20.51 50.45 L 48.48 2 A 4 4 0 0 1 55.41 2 L 103.57 85.42 A 4.3 4.3 0 0 1 99.84 91.87 L 77.12 91.87 A 18.7 18.7 0 0 1 60.92 82.52 L 48.73 61.39 A 24.15 24.15 0 0 0 20.51 50.45 Z";

export const ALIZE_LOGO_DROPLET_PATH =
  "M 0.62 84.89 L 12.05 65.09 A 17.85 17.85 0 1 1 27.51 91.87 L 4.65 91.87 A 4.65 4.65 0 0 1 0.62 84.89 Z";

interface AlizeLogoProps {
  /** Target width in dp (height is computed automatically to preserve exact aspect ratio). */
  size?: number;
  /** Explicit fill color. Defaults to theme primary text (#0A0A0A light / #FFFFFF dark). */
  color?: string;
}

export function AlizeLogo({ size = 36, color }: AlizeLogoProps) {
  const { colors } = useTheme();
  const fill = color ?? colors.text;
  const height = Math.round((size / ALIZE_LOGO_ASPECT_RATIO) * 100) / 100;

  return (
    <Svg width={size} height={height} viewBox={ALIZE_LOGO_VIEWBOX} fill="none">
      <Path d={ALIZE_LOGO_WING_PATH} fill={fill} />
      <Path d={ALIZE_LOGO_DROPLET_PATH} fill={fill} />
    </Svg>
  );
}
