import type P5 from "p5";

const width = 400,
	height = 400;
const pixelSize = 40;

export const djImageSketch = (p: P5) => {
	p.setup = () => {
		p.createCanvas(400, 400);
		p.pixelDensity(1);
		p.background(255);
		p.noStroke();
		p.fill(0);

		for (let x = 0; x < width; x += pixelSize) {
			for (let y = 0; y < height; y += pixelSize) {
				if (p.random() < 0.4) {
					p.rect(x, y, pixelSize, pixelSize);
				}
			}
		}

		// blue the edge of the boxes
		p.filter(p.BLUR, 45);

		p.loadPixels();

		for (let i = 0; i < p.pixels.length; i += 4) {
			const grain = p.random(-25, 25);
			const red = p.pixels[i];
			const green = p.pixels[i + 1];
			const blue = p.pixels[i + 2];

			if (red !== undefined && green !== undefined && blue !== undefined) {
				p.pixels[i] = red + grain;
				p.pixels[i + 1] = green + grain;
				p.pixels[i + 2] = blue + grain;
			}
		}

		p.updatePixels();

		p.filter(p.THRESHOLD, 0.5);
		//filter(BLUR, 0.1); // soften the grain
	};
};
