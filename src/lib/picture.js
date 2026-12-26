/** Attachment: show a Blob in an <img>. */
export const picture = (blob) => (img) => {
  const url = URL.createObjectURL(blob);
  img.src = url;
  return () => URL.revokeObjectURL(url);
};
