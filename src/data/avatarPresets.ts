export interface AvatarPreset {
  id: string;
  label: string;
  url: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'indian-man',
    label: 'Studio 1',
    url: '/src/assets/images/avatar_indian_man_1798221353066.jpg',
  },
  {
    id: 'indian-woman',
    label: 'Studio 2',
    url: '/src/assets/images/avatar_indian_woman_1798221354075.jpg',
  },
  {
    id: 'east-asian-woman',
    label: 'Studio 3',
    url: '/src/assets/images/avatar_east_asian_woman_1798221352679.jpg',
  },
  {
    id: 'european-man',
    label: 'Studio 4',
    url: '/src/assets/images/avatar_european_man_1798221353964.jpg',
  },
  {
    id: 'black-woman',
    label: 'Studio 5',
    url: '/src/assets/images/avatar_black_woman_1798221350834.jpg',
  },
  {
    id: 'hispanic-man',
    label: 'Studio 6',
    url: '/src/assets/images/avatar_hispanic_man_1798221355717.jpg',
  },
];

export function pickDemoAvatarUrl(index: number): string {
  return AVATAR_PRESETS[index % AVATAR_PRESETS.length].url;
}

export function compressAvatarFile(file: File, maxSize = 192): Promise<string> {
  if (!file.type.startsWith('image/')) {
    return Promise.reject(new Error('Please select an image file (JPG, PNG, or WebP).'));
  }
  if (file.size > 10 * 1024 * 1024) {
    return Promise.reject(new Error('Image must be smaller than 10 MB.'));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode the selected image.'));
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        const size = Math.min(maxSize, minSide);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing is unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 75_000 && quality > 0.45) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 82_000) {
          reject(new Error('Could not compress image small enough. Try another photo.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
