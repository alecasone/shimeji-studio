/* Shared sprite geometry for the browser scene and the transparent desktop window. */
(() => {
  class MascotSprites {
    constructor(pack, onImageReady) {
      this.pack = pack;
      this.onImageReady = onImageReady;
      this.images = new Map();
      this.sounds = new Set();
      this.revisions = new Map();
    }

    frame(pet) {
      const pose = pet.pose;
      if (!pose) return null;
      const rightImage = pet.lookRight && pose.getAttribute('ImageRight');
      const path = rightImage || pose.getAttribute('Image');
      const src = this.pack.url(path);
      if (!src) return null;
      if (!this.images.has(path)) {
        const image = new Image();
        this.images.set(path, image);
        // A pose can last just one tick. Redraw the current scene when the
        // sprite first loads, while that pose can still be on screen.
        image.onload = this.onImageReady;
        image.src = src;
      }
      const image = this.images.get(path);
      if (!image.naturalWidth) return null;
      const [ax, ay] = (pose.getAttribute('ImageAnchor') || '0,0').split(',').map(Number);
      const offsetX = pet.lookRight ? image.naturalWidth - ax : ax;
      return {
        path,
        src,
        x: pet.x - offsetX,
        y: pet.y - ay,
        width: image.naturalWidth,
        height: image.naturalHeight,
        flip: Boolean(pet.lookRight && !rightImage),
      };
    }

    coverage(frame) {
      const image = this.images.get(frame.path);
      if (this.lastMask?.image === image) return this.lastMask;
      const canvas = document.createElement('canvas');
      canvas.width = frame.width;
      canvas.height = frame.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, frame.width, frame.height).data;
      let lastPixel = frame.width * frame.height - 1;
      while (lastPixel >= 0 && !pixels[lastPixel * 4 + 3]) lastPixel--;
      this.lastMask = { image, pixels, bottom: Math.floor(lastPixel / frame.width) + 1 };
      return this.lastMask;
    }

    contains(pet, point) {
      const frame = this.frame(pet);
      if (!frame) return false;
      let x = Math.floor(point.x - frame.x);
      const y = Math.floor(point.y - frame.y);
      if (x < 0 || x >= frame.width || y < 0 || y >= frame.height) return false;
      if (frame.flip) x = frame.width - 1 - x;
      return this.coverage(frame).pixels[(y * frame.width + x) * 4 + 3] !== 0;
    }

    footY(pet) {
      const frame = this.frame(pet);
      if (frame) return frame.y + this.coverage(frame).bottom;
    }

    sound(pet, enabled) {
      if (!pet.pose || this.revisions.get(pet.id) === pet.frameRevision) return;
      this.revisions.set(pet.id, pet.frameRevision);
      const file = pet.pose.getAttribute('Sound');
      const url = enabled && file && this.pack.url(file);
      if (!url || this.sounds.size >= 12) return;
      const audio = new Audio(url);
      const level = Number(pet.pose.getAttribute('Volume') || 0);
      audio.volume = Number.isFinite(level) ? Math.min(1, Math.max(0, 10 ** (level / 20))) : 1;
      this.sounds.add(audio);
      const ended = () => this.sounds.delete(audio);
      audio.onended = audio.onerror = ended;
      audio.play().catch(ended);
    }

    silence() {
      for (const audio of this.sounds) audio.pause();
      this.sounds.clear();
    }

    dispose() {
      for (const image of this.images.values()) image.onload = null;
      this.images.clear();
      this.lastMask = null;
      this.revisions.clear();
      this.silence();
    }
  }

  globalThis.MascotSprites = MascotSprites;
})();
