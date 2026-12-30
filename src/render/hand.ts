import * as THREE from 'three';
import handData from '../assets/hand/hand.bin?inline';
import skinPicture from '../assets/hand/skin.webp?inline';
import skinAcross from '../assets/hand/skin-across.webp?inline';
import skinRough from '../assets/hand/skin-rough.webp?inline';
import skinUpward from '../assets/hand/skin-upward.webp?inline';
import { detailed, type Digit, JointedHand, type Pictures, readHand, readPictures } from './jointedHand';
import { shaded } from './palette';

// Kestrel's right hand and forearm in first person, made by tools/bake-kestrel-hand.mjs. With no rotation it lies palm down,
// fingers along -z, with the wrist at the origin.

export const DIGITS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'] as const;

interface Header {
  scale: number;
  digits: Digit[];
  tip: [number, number, number];
  /** `shown` is how many of the skin's corners a long sleeve leaves in sight. They come first. */
  parts: { name: string; vertices: number; indices: number; pictured: boolean; shown: number }[];
}

let model: { header: Header; skin: THREE.BufferGeometry; pictures: Pictures } | undefined;

/** Prepares the model once. Everything is part of the page itself, so nothing is downloaded. */
export async function loadHand(): Promise<void> {
  const { header, shapes } = readHand<Header>(handData);
  model = { header, skin: shapes.get('skin')!, pictures: await readPictures(skinPicture, skinAcross, skinUpward, skinRough) };
}

export class Hand extends JointedHand {
  readonly skin: THREE.SkinnedMesh;
  /** Where each bone is when the hand is at rest, in the forearm's space. */
  readonly restWorld: THREE.Matrix4[];
  /** The height of the middle of the forearm. */
  readonly middle = -0.002;

  /** `sleeved` leaves out the skin that lies deep in a long sleeve. */
  constructor(sleeved: boolean) {
    if (!model) throw new Error('Call loadHand first');
    const { header, skin, pictures } = model;
    super(header.digits, header.tip);
    this.restWorld = this.bones.map((bone) => bone.matrixWorld.clone());
    const shape = new THREE.BufferGeometry().setIndex(skin.getIndex());
    for (const [name, attribute] of Object.entries(skin.attributes)) shape.setAttribute(name, attribute);
    if (sleeved) shape.setDrawRange(0, header.parts[0]!.shown);
    const mesh = (this.skin = shaded(new THREE.SkinnedMesh(shape, detailed(pictures, 0.35, 0, this.closed))));
    mesh.frustumCulled = false;
    mesh.bind(this.skeleton, new THREE.Matrix4());
    this.root.add(mesh);
  }
}
