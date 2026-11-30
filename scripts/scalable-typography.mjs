// Tailwind rem sizes already scale. Include legacy arbitrary pixel typography,
// without scaling borders, viewport geometry or changing browser zoom.
export default function scalableTypography() {
  return {
    postcssPlugin: 'staysee-scalable-typography',
    OnceExit(root) {
      root.walkDecls(/^(font-size|line-height|letter-spacing)$/, declaration => {
        declaration.value = declaration.value.replace(/(-?\d*\.?\d+)px\b/g, (_, pixels) => `${Number(pixels) / 16}rem`);
      });
    },
  };
}
