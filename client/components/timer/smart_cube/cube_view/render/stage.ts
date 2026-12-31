import * as THREE from 'three';

import { isNative } from '../../../../../util/platform';
import { HOME_TILT_DEG, HOME_TURN_DEG } from '../view_defaults';

/**
 * Everything around the cube: renderer, camera, light and the shadow under it.
 *
 * Most of the look comes from the environment, not the lamps: a small studio (a dim
 * gradient dome and a few bright softboxes) is baked once into a reflection map, so every
 * glossy bevel picks up a soft highlight the way real plastic does. Three directional
 * lights add the key, fill and rim on top.
 *
 * The canvas is transparent: the page's own background (themes, wallpapers) shows behind.
 */

export type CubeQuality = 'low' | 'medium' | 'high';

export interface QualityConfig {
	maxPixelRatio: number;
	/** Pieces shadowing each other (visible inside an open turn). */
	selfShadows: boolean;
	shadowMapSize: number;
	softShadows: boolean;
	/** 'contact' follows the cube's real silhouette; 'blob' is a fixed soft disc. */
	floor: 'contact' | 'blob';
	/** No clear coat on the caps. */
	liteCaps: boolean;
}

export const QUALITY: Record<CubeQuality, QualityConfig> = {
	low: { maxPixelRatio: 1.5, selfShadows: false, shadowMapSize: 512, softShadows: false, floor: 'blob', liteCaps: true },
	medium: { maxPixelRatio: 2, selfShadows: true, shadowMapSize: 1024, softShadows: false, floor: 'contact', liteCaps: false },
	high: { maxPixelRatio: 2.5, selfShadows: true, shadowMapSize: 2048, softShadows: true, floor: 'contact', liteCaps: false },
};

/** A first guess from the hardware; frame timing corrects it while the cube moves. */
export function pickQuality(): CubeQuality {
	const nav: any = typeof navigator !== 'undefined' ? navigator : {};
	const cores = nav.hardwareConcurrency || 4;
	const memory = nav.deviceMemory || 4;
	if (cores <= 4 || memory <= 2) return 'low';
	const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
	return isNative() || coarse ? 'medium' : 'high';
}

/**
 * A second look at the cube from behind and below (the trainer's "back view"): beside the
 * front view, or small in its top-right corner over it, as cubing.js laid its two cameras out.
 * 'beside' is for a canvas half as large again as the cube's place: the front keeps its size,
 * a little to the left, and the back stands next to it.
 */
export type BackView = 'none' | 'side-by-side' | 'top-right' | 'beside';

/** Where the front and the back go: a square's left, bottom and side, as parts of the canvas. */
const BACK_LAYOUTS: Record<Exclude<BackView, 'none'>, [front: number[], back: number[]]> = {
	'side-by-side': [[0, 1 / 4, 1 / 2], [1 / 2, 1 / 4, 1 / 2]],
	'top-right': [[0, 0, 1], [3 / 4, 3 / 4, 1 / 4]],
	beside: [[0.04, 1 / 6, 2 / 3], [0.62, 0.44, 0.38]],
};

/**
 * From the front view to the back one. The home view is a tilt and a turn of the cube (the
 * camera stays put); the back view tilts the other way and turns half round, which is where
 * cubing.js put its back camera (latitude negated, longitude + 180). Applied on top of the
 * cube's orientation, the back always shows the far side of the cube the front shows.
 */
const TO_BACK = (() => {
	const deg = Math.PI / 180;
	const home = new THREE.Quaternion().setFromEuler(new THREE.Euler(HOME_TILT_DEG * deg, -HOME_TURN_DEG * deg, 0));
	const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(-HOME_TILT_DEG * deg, (180 - HOME_TURN_DEG) * deg, 0));
	return back.multiply(home.invert());
})();

/** Narrow lens from far away: the cube keeps its proportions instead of bulging. */
const FOV = 26;
/** The table under the cube, in the tilted frame, this far below the cube's bottom face. */
const FLOOR_GAP = 0.45;
/** How far below the core the camera sits, per unit of the puzzle's half-width. */
const CAMERA_DROP = 0.2;

function studioScene(): THREE.Scene {
	const scene = new THREE.Scene();
	const dome = new THREE.SphereGeometry(30, 32, 16);
	const pos = dome.attributes.position;
	const colors: number[] = [];
	// The top stays moderate: the cube's top face mirrors this part of the dome, and a bright
	// sky there washes the top colour out to pastel.
	const low = new THREE.Color('#202227').convertSRGBToLinear();
	const high = new THREE.Color('#6c7078').convertSRGBToLinear();
	const c = new THREE.Color();
	for (let i = 0; i < pos.count; i++) {
		const t = THREE.MathUtils.smoothstep(pos.getY(i) / 30, -0.35, 0.85);
		c.copy(low).lerp(high, t);
		colors.push(c.r, c.g, c.b);
	}
	dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
	scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

	const softbox = (w: number, h: number, intensity: number, at: [number, number, number], tint = '#ffffff') => {
		const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(intensity), side: THREE.DoubleSide });
		const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
		panel.position.set(...at);
		panel.lookAt(0, 0, 0);
		scene.add(panel);
	};
	// Big key box above and to the left, a tall strip on the right, a rim bar behind, a
	// small one overhead and a faint cool bounce from below.
	softbox(11, 7, 5.5, [-8, 11, 9]);
	softbox(3, 11, 2.4, [13, 2, 5], '#eaf0ff');
	softbox(13, 2.2, 1.7, [3, 5, -14]);
	softbox(6, 6, 0.9, [0, 15, 3]);
	softbox(16, 4, 0.6, [0, -11, 6], '#d6ddf5');
	return scene;
}

/**
 * The studio baked into a reflection map for `renderer` (a map belongs to one context).
 * Everything here is placed for a camera on +z looking at the cube; `turn` turns the studio
 * with a camera that looks from elsewhere, so the softboxes stay where that camera sees them.
 * The landing cube's camera looks down from a corner.
 */
export function bakeStudio(renderer: THREE.WebGLRenderer, turn?: THREE.Quaternion): THREE.WebGLRenderTarget {
	const pmrem = new THREE.PMREMGenerator(renderer);
	const studio = studioScene();
	if (turn) {
		const rig = new THREE.Group();
		rig.quaternion.copy(turn);
		for (const child of [...studio.children]) rig.add(child);
		studio.add(rig);
	}
	const target = pmrem.fromScene(studio, 0.03);
	pmrem.dispose();
	// Only needed for the bake; left alive, its buffers sit on the GPU for the view's life.
	studio.traverse((o) => {
		const mesh = o as THREE.Mesh;
		if (!mesh.isMesh) return;
		mesh.geometry.dispose();
		(mesh.material as THREE.Material).dispose();
	});
	return target;
}

/**
 * Key, fill and rim, placed like the studio for a camera on +z. The key is the one that casts
 * shadows; fitting its shadow camera to the cube is the caller's job.
 */
export function studioLights(): { rig: THREE.Group; key: THREE.DirectionalLight } {
	const rig = new THREE.Group();
	const key = new THREE.DirectionalLight(0xffffff, 2.6);
	key.position.set(-4.5, 7.5, 6);
	rig.add(key);
	const fill = new THREE.DirectionalLight(0xe4ebff, 1.4);
	fill.position.set(7, 1.5, 4);
	rig.add(fill);
	const rim = new THREE.DirectionalLight(0xffffff, 1.0);
	rim.position.set(2.5, 5, -8);
	rig.add(rim);
	return { rig, key };
}

const blurVertex = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;
const blurFragment = `
uniform sampler2D tMap;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
	vec4 sum = texture2D( tMap, vUv ) * 0.2270;
	sum += texture2D( tMap, vUv + uStep * 1.3846 ) * 0.3162;
	sum += texture2D( tMap, vUv - uStep * 1.3846 ) * 0.3162;
	sum += texture2D( tMap, vUv + uStep * 3.2308 ) * 0.0703;
	sum += texture2D( tMap, vUv - uStep * 3.2308 ) * 0.0703;
	gl_FragColor = sum;
}
`;

/**
 * Soft shadow on an invisible table. The cube is rendered from below, straight up, into a
 * small target with nearness to the table as opacity, then blurred. Redrawn only when the
 * cube has moved.
 */
class ContactShadow {
	readonly group = new THREE.Group();
	private target: THREE.WebGLRenderTarget;
	private scratch: THREE.WebGLRenderTarget;
	private camera: THREE.OrthographicCamera;
	private depth: THREE.ShaderMaterial;
	private blur: THREE.ShaderMaterial;
	private quad: THREE.Mesh;
	private quadScene = new THREE.Scene();
	private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	readonly plane: THREE.Mesh;

	constructor(width: number, height: number, resolution = 256) {
		const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat };
		this.target = new THREE.WebGLRenderTarget(resolution, resolution, opts);
		this.scratch = new THREE.WebGLRenderTarget(resolution, resolution, opts);

		// Looks straight up from the table.
		this.camera = new THREE.OrthographicCamera(-width / 2, width / 2, width / 2, -width / 2, 0, height);
		this.camera.rotation.x = Math.PI / 2;
		this.group.add(this.camera);

		this.depth = new THREE.ShaderMaterial({
			uniforms: { uFar: { value: height } },
			vertexShader: `
				varying float vHeight;
				void main() {
					vec4 mv = modelViewMatrix * vec4( position, 1.0 );
					vHeight = -mv.z;
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: `
				uniform float uFar;
				varying float vHeight;
				void main() {
					float k = 1.0 - clamp( vHeight / uFar, 0.0, 1.0 );
					gl_FragColor = vec4( 0.0, 0.0, 0.0, k * k );
				}`,
		});

		this.blur = new THREE.ShaderMaterial({
			uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() } },
			vertexShader: blurVertex,
			fragmentShader: blurFragment,
			depthTest: false,
			depthWrite: false,
		});
		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
		this.quadScene.add(this.quad);

		// Fades out towards its rim so the shadow never ends in a visible edge.
		const planeMaterial = new THREE.ShaderMaterial({
			uniforms: { tMap: { value: this.target.texture }, uOpacity: { value: 0.6 } },
			vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
			fragmentShader: `
				uniform sampler2D tMap;
				uniform float uOpacity;
				varying vec2 vUv;
				void main() {
					float a = texture2D( tMap, vUv ).a;
					float rim = 1.0 - smoothstep( 0.3, 0.5, length( vUv - 0.5 ) );
					gl_FragColor = vec4( 0.0, 0.0, 0.0, a * rim * uOpacity );
				}`,
			transparent: true,
			depthWrite: false,
		});
		this.plane = new THREE.Mesh(new THREE.PlaneGeometry(width, width), planeMaterial);
		// Seen from below by the shadow camera, so the texture has to be flipped back.
		this.plane.rotation.x = -Math.PI / 2;
		this.plane.scale.y = -1;
		this.plane.renderOrder = -1;
		this.group.add(this.plane);
	}

	render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[]) {
		const previousTarget = renderer.getRenderTarget();
		const clearColor = renderer.getClearColor(new THREE.Color());
		const clearAlpha = renderer.getClearAlpha();
		const shadowAutoUpdate = renderer.shadowMap.autoUpdate;
		const visible = hide.map((o) => o.visible);
		hide.forEach((o) => (o.visible = false));
		this.plane.visible = false;
		renderer.shadowMap.autoUpdate = false;

		scene.overrideMaterial = this.depth;
		renderer.setClearColor(0x000000, 0);
		renderer.setRenderTarget(this.target);
		renderer.clear();
		renderer.render(scene, this.camera);
		scene.overrideMaterial = null;

		const texel = 1 / this.target.width;
		this.blurPass(renderer, 3.2 * texel);
		this.blurPass(renderer, 1.4 * texel);

		hide.forEach((o, i) => (o.visible = visible[i]));
		this.plane.visible = true;
		renderer.shadowMap.autoUpdate = shadowAutoUpdate;
		renderer.setRenderTarget(previousTarget);
		renderer.setClearColor(clearColor, clearAlpha);
	}

	private blurPass(renderer: THREE.WebGLRenderer, step: number) {
		this.blur.uniforms.tMap.value = this.target.texture;
		this.blur.uniforms.uStep.value.set(step, 0);
		renderer.setRenderTarget(this.scratch);
		renderer.render(this.quadScene, this.quadCamera);
		this.blur.uniforms.tMap.value = this.scratch.texture;
		this.blur.uniforms.uStep.value.set(0, step);
		renderer.setRenderTarget(this.target);
		renderer.render(this.quadScene, this.quadCamera);
	}

	dispose() {
		this.target.dispose();
		this.scratch.dispose();
		this.depth.dispose();
		this.blur.dispose();
		this.quad.geometry.dispose();
		this.plane.geometry.dispose();
		(this.plane.material as THREE.Material).dispose();
	}
}

/** Fixed soft disc for weak devices: no extra render, one textured quad. */
function blobShadow(width: number): THREE.Mesh {
	const material = new THREE.ShaderMaterial({
		vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
		fragmentShader: `
			varying vec2 vUv;
			void main() {
				float d = length( vUv - 0.5 ) * 2.0;
				float a = 1.0 - smoothstep( 0.0, 1.0, d );
				gl_FragColor = vec4( 0.0, 0.0, 0.0, a * a * 0.5 );
			}`,
		transparent: true,
		depthWrite: false,
	});
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width), material);
	mesh.rotation.x = -Math.PI / 2;
	mesh.renderOrder = -1;
	return mesh;
}

export class Stage {
	readonly renderer: THREE.WebGLRenderer;
	readonly scene = new THREE.Scene();
	readonly camera: THREE.PerspectiveCamera;
	/** Holds the cube; its rotation is the viewing angle plus the gyro. */
	readonly cubeRoot = new THREE.Group();
	quality: CubeQuality;
	private config: QualityConfig;
	private key: THREE.DirectionalLight;
	/** Key, fill and rim; turned upside down for the back view (see render). */
	private lights: THREE.Group;
	private floor = new THREE.Group();
	private contact: ContactShadow | null = null;
	private blob: THREE.Mesh | null = null;
	private envTarget: THREE.WebGLRenderTarget;
	private cssSize = 1;
	/** How much larger the page draws the canvas than its CSS size, see resize. */
	private displayScale = 1;
	/** 0 until the first quality is applied. */
	private pixelRatio = 0;
	/** Radius of a sphere the cube never leaves, whatever its orientation. */
	private reach: number;
	shadowDirty = true;

	/**
	 * `floor: false` leaves out the table and its shadow and centres the camera on the cube: a
	 * still picture (trainer case images) is the cube alone, as large as the frame allows.
	 * `margin`: how far beyond the faces something is drawn (the floating hints), so the
	 * framing keeps it in view.
	 */
	constructor(canvas: HTMLCanvasElement, quality: CubeQuality, puzzleHalf: number, tableTilt: THREE.Quaternion, {floor = true, margin = 0} = {}) {
		this.quality = quality;
		this.config = QUALITY[quality];
		this.reach = Math.hypot(puzzleHalf + margin, puzzleHalf, puzzleHalf) + 0.02;

		const renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			alpha: true,
			powerPreference: quality === 'low' ? 'low-power' : 'default',
		});
		renderer.setClearColor(0x000000, 0);
		renderer.outputEncoding = THREE.sRGBEncoding;
		// Tone mapping happens in the materials, see materials.ts.
		renderer.toneMapping = THREE.NoToneMapping;
		// r125's legacy mode multiplies every lamp by pi, which washed the colours towards white.
		// Per renderer, not global: the landing cube's renderer opts in the same way (its skin.ts).
		renderer.physicallyCorrectLights = true;
		renderer.shadowMap.enabled = true;
		this.renderer = renderer;

		this.envTarget = this.bakeEnvironment();
		// A lost context takes the baked reflection map with it (three re-uploads geometry and
		// image textures on its own, not render-target contents), so it is baked again. three's
		// own restore listener was added first, so the context is usable by the time this runs.
		canvas.addEventListener('webglcontextrestored', this.onContextRestored);

		// The camera sits a little below the core so the shadow in front of the cube stays in
		// frame, and far enough that the cube's whole reach still fits from there.
		this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 100);
		const halfFov = THREE.MathUtils.degToRad(FOV / 2);
		const drop = floor ? puzzleHalf * CAMERA_DROP : 0;
		let distance = this.reach / Math.sin(halfFov);
		while (Math.atan(drop / distance) + Math.asin(this.reach / distance) > halfFov) distance += 0.05;
		this.camera.position.set(0, -drop, distance);

		const { rig, key } = studioLights();
		this.lights = rig;
		this.key = key;
		const shadowCamera = this.key.shadow.camera;
		shadowCamera.left = shadowCamera.bottom = -this.reach;
		shadowCamera.right = shadowCamera.top = this.reach;
		const keyDistance = this.key.position.length();
		shadowCamera.near = keyDistance - this.reach - 0.5;
		shadowCamera.far = keyDistance + this.reach + 0.5;
		this.key.shadow.bias = -0.0004;
		this.key.shadow.normalBias = 0.012;
		this.scene.add(this.lights);

		this.scene.add(this.cubeRoot);

		// The table is level in the tilted frame the cube rests in, so the camera sees it from
		// above even though the camera itself looks straight ahead.
		if (floor) {
			this.floor.quaternion.copy(tableTilt);
			const floorHeight = -(puzzleHalf + FLOOR_GAP);
			const floorWidth = this.reach * 2.6;
			this.contact = new ContactShadow(floorWidth, puzzleHalf * 3.2);
			this.contact.group.position.y = floorHeight;
			this.floor.add(this.contact.group);
			this.blob = blobShadow(puzzleHalf * 3.4);
			this.blob.position.y = floorHeight;
			this.floor.add(this.blob);
			this.scene.add(this.floor);
		}

		this.applyQuality();
	}

	get liteCaps(): boolean {
		return this.config.liteCaps;
	}

	private bakeEnvironment(): THREE.WebGLRenderTarget {
		const target = bakeStudio(this.renderer);
		this.scene.environment = target.texture;
		return target;
	}

	private onContextRestored = () => {
		// The old map is not disposed: its GL objects died with the lost context, and deleting
		// them on the new one only raises INVALID_OPERATION warnings.
		this.envTarget = this.bakeEnvironment();
		this.shadowDirty = true;
	};

	setQuality(quality: CubeQuality) {
		if (quality === this.quality) return;
		this.quality = quality;
		this.config = QUALITY[quality];
		this.applyQuality();
	}

	private applyQuality() {
		const c = this.config;
		this.key.castShadow = c.selfShadows;
		this.renderer.shadowMap.type = c.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
		if (this.key.shadow.mapSize.x !== c.shadowMapSize) {
			this.key.shadow.mapSize.set(c.shadowMapSize, c.shadowMapSize);
			// r125 types the map as a bare RenderTarget; at runtime it is a WebGLRenderTarget.
			(this.key.shadow.map as THREE.WebGLRenderTarget | null)?.dispose();
			(this.key.shadow as any).map = null;
		}
		if (this.contact) this.contact.group.visible = c.floor === 'contact';
		if (this.blob) this.blob.visible = c.floor === 'blob';
		// Start at the tier's best; a later tier change never raises what timing lowered.
		this.setPixelRatio(this.pixelRatio ? Math.min(this.pixelRatio, c.maxPixelRatio) : c.maxPixelRatio);
		this.shadowDirty = true;
	}

	get maxPixelRatio(): number {
		const screen = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
		return Math.min(screen * this.displayScale, this.config.maxPixelRatio);
	}

	get currentPixelRatio(): number {
		return this.pixelRatio;
	}

	/**
	 * How far frame timing may lower the resolution. A view drawn larger starts from a ratio the
	 * steps do not divide evenly: from 1.1 one step ended at 0.85, softer than the cube ever was.
	 */
	get minPixelRatio(): number {
		return this.displayScale > 1 ? Math.min(1, this.maxPixelRatio) : 0.75;
	}

	setPixelRatio(ratio: number) {
		const next = Math.max(this.minPixelRatio, Math.min(ratio, this.maxPixelRatio));
		if (Math.abs(next - this.pixelRatio) < 0.001) return;
		this.pixelRatio = next;
		this.renderer.setPixelRatio(next);
		this.renderer.setSize(this.cssSize, this.cssSize, false);
	}

	/**
	 * `displayScale`: the timer around the canvas is drawn this much larger (CSS zoom), so it
	 * takes that many more pixels to stay sharp. A smaller timer keeps the pixels it had.
	 */
	resize(cssSize: number, displayScale = 1) {
		this.cssSize = Math.max(1, Math.round(cssSize));
		const nextScale = Math.max(1, displayScale);
		if (nextScale !== this.displayScale) {
			// Frame timing may have lowered the resolution already: only a view at its best moves along.
			const atBest = this.pixelRatio >= this.maxPixelRatio - 0.001;
			this.displayScale = nextScale;
			this.pixelRatio = atBest ? this.maxPixelRatio : Math.min(this.pixelRatio, this.maxPixelRatio);
		}
		this.renderer.setPixelRatio(this.pixelRatio);
		this.renderer.setSize(this.cssSize, this.cssSize, false);
	}

	/** Exactly this many pixels a side, whatever the screen: for a picture, not a view. */
	setPixels(pixels: number) {
		this.displayScale = 1;
		this.pixelRatio = 1;
		this.resize(pixels);
	}

	render(back: BackView = 'none') {
		// Lost but not announced yet: three would throw. The restore handlers draw it again.
		if (this.renderer.getContext().isContextLost()) return;

		if (this.contact && this.config.floor === 'contact' && this.shadowDirty) {
			this.contact.render(this.renderer, this.scene, [this.blob as THREE.Object3D]);
		}
		this.shadowDirty = false;
		if (back === 'none') {
			this.renderer.render(this.scene, this.camera);
			return;
		}

		// Two passes into one canvas, one context: viewports and scissors, square so the cube
		// keeps its shape. The back is drawn over the front.
		const r = this.renderer;
		const s = this.cssSize;
		const [frontAt, backAt] = BACK_LAYOUTS[back].map((square) => square.map((part) => part * s));
		const front = this.cubeRoot.quaternion.clone();
		r.setViewport(0, 0, s, s);
		r.clear();
		r.autoClear = false;
		r.setScissorTest(true);
		this.pass(frontAt);
		// The table belongs to the front: from behind and below it would cover the cube. The
		// lamps turn upside down: the face the back view looks up at (the bottom) faces away
		// from them and drew a white bottom grey, too close to the trainer's masked grey.
		this.cubeRoot.quaternion.premultiply(TO_BACK);
		this.floor.visible = false;
		this.lights.scale.y = -1;
		this.pass(backAt);
		this.lights.scale.y = 1;
		this.floor.visible = true;
		this.cubeRoot.quaternion.copy(front);
		r.setScissorTest(false);
		r.setViewport(0, 0, s, s);
		r.autoClear = true;
	}

	/** One square view at (x, y) from the bottom left, CSS pixels; depth cleared, colour kept. */
	private pass([x, y, size]: number[]) {
		this.renderer.setViewport(x, y, size, size);
		this.renderer.setScissor(x, y, size, size);
		this.renderer.clearDepth();
		this.renderer.render(this.scene, this.camera);
	}

	dispose() {
		this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
		this.contact?.dispose();
		if (this.blob) {
			this.blob.geometry.dispose();
			(this.blob.material as THREE.Material).dispose();
		}
		this.envTarget.dispose();
		(this.key.shadow.map as THREE.WebGLRenderTarget | null)?.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
	}
}
