/*
  Picks the right size for the screen, keeps its space while loading, and shows the tiny blurred
  stand-in behind itself until the picture arrives.
*/
export default function SmartImage({ image, sizes, eager = false, className = "" }) {
  // A picture already in the browser's cache needs no blurred stand-in.
  const settle = (img) => { if (img?.complete && img.naturalWidth) img.style.backgroundImage = "none"; };
  return (
    <img
      ref={settle}
      src={image.url} srcSet={image.srcset || undefined} sizes={image.srcset ? sizes : undefined}
      width={image.width || undefined} height={image.height || undefined} alt={image.alt}
      loading={eager ? "eager" : "lazy"} decoding="async" fetchPriority={eager ? "high" : undefined}
      className={className}
      style={image.placeholder ? { backgroundImage: `url(${image.placeholder})`, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" } : undefined}
      onLoad={(e) => { e.currentTarget.style.backgroundImage = "none"; }}
    />
  );
}
