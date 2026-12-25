// Small pictures into JPEGs, out of the way of the page you are turning (thumbs.js asks it).

onmessage = async ({ data: { n, image, type, quality } }) => {
  let blob = null;
  try {
    const c = new OffscreenCanvas(image.width, image.height);
    c.getContext('2d').drawImage(image, 0, 0);
    blob = await c.convertToBlob({ type, quality });
  } catch {
    /* (the page does it, then) */
  }
  image.close();
  postMessage({ n, blob });
};
