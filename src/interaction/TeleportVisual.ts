import * as THREE from 'three';

/**
 * Visual feedback for teleportation:
 *  - Luminous double-ring floor landing reticle with translucent vertical beacon
 *  - Directional landing arrow (visible when aiming landing direction on desktop or VR)
 *  - Smooth parabolic trajectory arc for VR controller aiming
 */

const ARC_SEGMENTS = 28;

export class TeleportVisual {
  readonly root = new THREE.Group();
  readonly reticle = new THREE.Group();
  readonly arrowGroup = new THREE.Group();
  readonly arc: THREE.Line;

  private readonly arcPositions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  private readonly outerRingMat: THREE.MeshBasicMaterial;
  private readonly innerDiscMat: THREE.MeshBasicMaterial;
  private readonly arrowMat: THREE.MeshBasicMaterial;
  private readonly arcMat: THREE.LineBasicMaterial;
  private readonly validColor = new THREE.Color('#eab46d');
  private readonly invalidColor = new THREE.Color('#d65a4f');

  constructor() {
    this.root.name = 'TeleportVisual';

    const outerGeo = new THREE.RingGeometry(0.24, 0.295, 48);
    outerGeo.rotateX(-Math.PI / 2);
    this.outerRingMat = new THREE.MeshBasicMaterial({
      color: this.validColor,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(outerGeo, this.outerRingMat);
    outer.position.y = 0.015;
    outer.raycast = () => {};
    this.reticle.add(outer);

    const innerGeo = new THREE.CircleGeometry(0.11, 32);
    innerGeo.rotateX(-Math.PI / 2);
    this.innerDiscMat = new THREE.MeshBasicMaterial({
      color: this.validColor,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(innerGeo, this.innerDiscMat);
    inner.position.y = 0.013;
    inner.raycast = () => {};
    this.reticle.add(inner);

    const beamGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 32, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: this.validColor,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 0.18;
    beam.raycast = () => {};
    this.reticle.add(beam);

    // Directional landing chevron pointing toward local -Z (matching camera yaw convention)
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.44);
    arrowShape.lineTo(0.13, 0.29);
    arrowShape.lineTo(0.055, 0.31);
    arrowShape.lineTo(0.055, 0.24);
    arrowShape.lineTo(-0.055, 0.24);
    arrowShape.lineTo(-0.055, 0.31);
    arrowShape.lineTo(-0.13, 0.29);
    arrowShape.closePath();

    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(-Math.PI / 2);
    this.arrowMat = new THREE.MeshBasicMaterial({
      color: this.validColor,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const arrowMesh = new THREE.Mesh(arrowGeo, this.arrowMat);
    arrowMesh.position.y = 0.018;
    arrowMesh.raycast = () => {};
    this.arrowGroup.add(arrowMesh);
    this.arrowGroup.visible = false;
    this.reticle.add(this.arrowGroup);

    this.reticle.visible = false;
    this.root.add(this.reticle);

    // Parabolic aim arc for VR
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    this.arcMat = new THREE.LineBasicMaterial({
      color: this.validColor,
      transparent: true,
      opacity: 0.85,
    });
    this.arc = new THREE.Line(arcGeo, this.arcMat);
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.arc.raycast = () => {};
    this.root.add(this.arc);
  }

  showReticle(x: number, y: number, z: number, valid = true, timeSec = 0, facingYaw?: number): void {
    this.reticle.visible = true;
    this.reticle.position.set(x, y, z);
    const pulse = 1 + Math.sin(timeSec * 5.2) * 0.045;
    this.reticle.scale.set(pulse, 1, pulse);
    const col = valid ? this.validColor : this.invalidColor;
    this.outerRingMat.color.copy(col);
    this.innerDiscMat.color.copy(col);
    this.arrowMat.color.copy(col);

    if (facingYaw !== undefined) {
      this.arrowGroup.visible = true;
      this.arrowGroup.rotation.y = facingYaw;
    } else {
      this.arrowGroup.visible = false;
    }
  }

  traceParabolicArc(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    targets: THREE.Object3D[],
    raycaster: THREE.Raycaster,
    timeSec: number,
  ): THREE.Vector3 | null {
    const speed = 6.2;
    const gravity = -9.8;
    const dt = 0.055;

    const p0 = origin.clone();
    const p1 = new THREE.Vector3();
    const segDir = new THREE.Vector3();
    const v0 = direction.clone().normalize().multiplyScalar(speed);

    let hitPoint: THREE.Vector3 | null = null;
    let lastIndex = ARC_SEGMENTS;

    this.setArcVertex(0, p0);

    for (let i = 1; i <= ARC_SEGMENTS; i++) {
      const t = i * dt;
      p1.set(
        origin.x + v0.x * t,
        origin.y + v0.y * t + 0.5 * gravity * t * t,
        origin.z + v0.z * t,
      );

      segDir.subVectors(p1, p0);
      const len = segDir.length();
      if (len > 0.0001) {
        segDir.divideScalar(len);
        raycaster.set(p0, segDir);
        raycaster.near = 0;
        raycaster.far = len;
        const hits = raycaster.intersectObjects(targets, true);
        if (hits.length > 0) {
          hitPoint = hits[0].point.clone();
          this.setArcVertex(i, hitPoint);
          lastIndex = i;
          break;
        }
      }

      this.setArcVertex(i, p1);
      p0.copy(p1);
      if (p1.y < -0.5) {
        lastIndex = i;
        break;
      }
    }

    const endX = this.arcPositions[lastIndex * 3];
    const endY = this.arcPositions[lastIndex * 3 + 1];
    const endZ = this.arcPositions[lastIndex * 3 + 2];
    for (let j = lastIndex + 1; j <= ARC_SEGMENTS; j++) {
      this.arcPositions[j * 3] = endX;
      this.arcPositions[j * 3 + 1] = endY;
      this.arcPositions[j * 3 + 2] = endZ;
    }

    const attr = this.arc.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.arc.visible = true;
    this.arcMat.color.copy(hitPoint ? this.validColor : this.invalidColor);

    if (hitPoint) {
      this.showReticle(hitPoint.x, hitPoint.y, hitPoint.z, true, timeSec);
    } else {
      this.reticle.visible = false;
    }
    return hitPoint;
  }

  private setArcVertex(i: number, p: THREE.Vector3): void {
    this.arcPositions[i * 3] = p.x;
    this.arcPositions[i * 3 + 1] = p.y;
    this.arcPositions[i * 3 + 2] = p.z;
  }

  hide(): void {
    this.reticle.visible = false;
    this.arrowGroup.visible = false;
    this.arc.visible = false;
  }
}
