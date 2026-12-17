import React, { useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SvgUri } from "react-native-svg";
import { Image as ImageIcon } from "lucide-react-native";
import { resolveAssetUrl } from "../config/env";
import { useTheme } from "../theme/ThemeProvider";

interface AlizeImageProps {
  uri: string | null | undefined;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  resizeMode?: "cover" | "contain";
}

/**
 * Renders both raster images (/api/uploads/*, local picker URIs) and remote SVGs
 * (/venues/*.svg) from https://alize.network with graceful fallback.
 */
export function AlizeImage({
  uri,
  style,
  imageStyle,
  resizeMode = "cover",
}: AlizeImageProps) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);

  const resolved = resolveAssetUrl(uri);
  const isSvg = Boolean(resolved && /\.svg(\?.*)?$/i.test(resolved));

  if (!resolved || failed) {
    return (
      <View
        style={[
          styles.fallback,
          { backgroundColor: colors.cardMuted },
          style,
        ]}
      >
        <ImageIcon size={24} color={colors.textMuted} strokeWidth={1.6} />
      </View>
    );
  }

  if (isSvg) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: colors.cardMuted },
          style,
        ]}
      >
        <SvgUri
          uri={resolved}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid slice"
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <Image
        source={{ uri: resolved }}
        style={[styles.fill, imageStyle]}
        resizeMode={resizeMode}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: "hidden",
  },
  fill: {
    width: "100%",
    height: "100%",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});
