import type P5 from "p5";

export const djImageSketch = (p: P5) => {
	p.setup = () => {
		p.pixelDensity(1);
		p.createCanvas(400, 400);
		p.noLoop();
	};

	p.draw = () => {
		p.background(255);
		p.noStroke();
		p.fill(0);
		p.rect(100, 150, 200, 100);
	};
};
