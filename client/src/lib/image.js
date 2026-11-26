/**
 * Downscale a phone photo before uploading: the API stores photos inline, so a
 * 4 MB camera shot would blow past the body limit.
 */
export const compressImage = (file, { maxSize = 900, quality = 0.7 } = {}) =>
  new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Choose a photo taken with your camera.'));
      return;
    }
    if (file.type === 'image/gif' || file.type === 'image/svg+xml') {
      reject(new Error('Use a JPEG, PNG or WebP photo.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('That photo could not be read.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('That photo could not be read.'));
      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
