import * as THREE from 'three'

export interface IslandController {
  tick: (elapsed: number, dt: number, reducedMotion: boolean) => void
}

export function buildCityIsland(
  scene: THREE.Scene,
  track: <T extends THREE.BufferGeometry | THREE.Material | THREE.Texture>(item: T) => T,
  plate: { width: number; depth: number },
): IslandController {
  const halfW = plate.width / 2
  const halfD = plate.depth / 2

  /* ——— 1. Solid 3D Ocean around the island ——————————————————————————————— */
  const waterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x071a20,
      roughness: 0.18,
      metalness: 0.38,
    }),
  )
  const waterGeo = track(new THREE.BoxGeometry(plate.width + 28, 0.9, plate.depth + 24))
  const water = new THREE.Mesh(waterGeo, waterMat)
  water.position.set(0, -0.68, 0)
  water.receiveShadow = true
  scene.add(water)

  // Subtle shoreline foam / seawall rim
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x163840,
      roughness: 0.55,
      metalness: 0.1,
    }),
  )
  const rimGeo = track(new THREE.BoxGeometry(plate.width + 1.2, 0.25, plate.depth + 1.2))
  const rim = new THREE.Mesh(rimGeo, rimMat)
  rim.position.set(0, -0.25, 0)
  rim.receiveShadow = true
  scene.add(rim)

  /* ——— 2. Shipyard / Harbor (front-right water) ————————————————————————— */
  const dockMat = track(new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.75 }))
  const dock = new THREE.Mesh(track(new THREE.BoxGeometry(8.5, 0.35, 3.2)), dockMat)
  dock.position.set(halfW + 3.8, -0.08, halfD - 4.5)
  dock.castShadow = true
  dock.receiveShadow = true
  scene.add(dock)

  // Harbor crane
  const craneMat = track(new THREE.MeshStandardMaterial({ color: 0xc86432, roughness: 0.5 }))
  const craneMast = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 3.2, 0.45)), craneMat)
  craneMast.position.set(halfW + 3.2, 1.6, halfD - 4.5)
  craneMast.castShadow = true
  scene.add(craneMast)

  const craneArm = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.3, 0.35)), craneMat)
  craneArm.position.set(halfW + 4.8, 3.1, halfD - 4.5)
  craneArm.castShadow = true
  scene.add(craneArm)

  // Shipping containers on dock
  const containerColors = [0x9e3a32, 0x2a6b68, 0xc48b2c]
  containerColors.forEach((col, i) => {
    const mat = track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 }))
    const box = new THREE.Mesh(track(new THREE.BoxGeometry(1.6, 0.7, 0.8)), mat)
    box.position.set(halfW + 1.4 + i * 1.9, 0.45, halfD - 5.2)
    box.castShadow = true
    scene.add(box)
  })

  // 3D LEGO-style cargo ship gliding in the water
  const ship = new THREE.Group()
  const legoBlue = track(new THREE.MeshStandardMaterial({ color: 0x1b66c9, roughness: 0.38 }))
  const legoGrey = track(new THREE.MeshStandardMaterial({ color: 0x8e959c, roughness: 0.45 }))
  const legoWhite = track(new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.35 }))
  const legoYellow = track(new THREE.MeshStandardMaterial({ color: 0xe6b822, roughness: 0.4 }))
  const legoRed = track(new THREE.MeshStandardMaterial({ color: 0xc9302c, roughness: 0.4 }))
  const legoGlass = track(new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.2 }))
  const legoBeacon = track(
    new THREE.MeshStandardMaterial({
      color: 0xf5d63d,
      emissive: 0xf5d63d,
      emissiveIntensity: 0.5,
    }),
  )

  // Stepped blue hull + tapered bow
  const hullMain = new THREE.Mesh(track(new THREE.BoxGeometry(1.7, 0.7, 4.4)), legoBlue)
  hullMain.castShadow = true
  ship.add(hullMain)

  const bowStep1 = new THREE.Mesh(track(new THREE.BoxGeometry(1.25, 0.72, 0.9)), legoBlue)
  bowStep1.position.set(0, 0.04, 2.45)
  bowStep1.castShadow = true
  ship.add(bowStep1)

  const bowStep2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.75, 0.74, 0.7)), legoBlue)
  bowStep2.position.set(0, 0.08, 3.05)
  bowStep2.castShadow = true
  ship.add(bowStep2)

  // Grey deck
  const deck = new THREE.Mesh(track(new THREE.BoxGeometry(1.5, 0.1, 4.0)), legoGrey)
  deck.position.set(0, 0.38, 0.05)
  ship.add(deck)

  // Yellow & Red LEGO containers
  const yellowCont = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.65, 1.25)), legoYellow)
  yellowCont.position.set(0, 0.72, 0.85)
  yellowCont.castShadow = true
  ship.add(yellowCont)

  const redCont = new THREE.Mesh(track(new THREE.BoxGeometry(1.15, 0.65, 1.25)), legoRed)
  redCont.position.set(0, 0.72, -0.55)
  redCont.castShadow = true
  ship.add(redCont)

  // White bridge / cabin at stern
  const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(1.35, 0.95, 1.0)), legoWhite)
  cabin.position.set(0, 0.88, -1.75)
  cabin.castShadow = true
  ship.add(cabin)

  const cabinWindows = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.22, 0.55)), legoGlass)
  cabinWindows.position.set(0, 1.15, -1.65)
  ship.add(cabinWindows)

  // Bow mast + yellow beacon + deck crane
  const bowMast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.06, 1.4, 8)), legoWhite)
  bowMast.position.set(0, 1.1, 2.2)
  ship.add(bowMast)

  const beacon = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.18, 0.14)), legoBeacon)
  beacon.position.set(0, 1.85, 2.2)
  ship.add(beacon)

  const cranePost = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.06, 1.2, 8)), legoWhite)
  cranePost.position.set(0.45, 1.0, 0.15)
  ship.add(cranePost)

  const craneJib = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.08, 1.3)), legoWhite)
  craneJib.position.set(0.25, 1.45, 0.55)
  craneJib.rotation.x = -0.35
  craneJib.rotation.y = 0.35
  ship.add(craneJib)

  ship.position.set(halfW + 7.5, -0.05, halfD + 3)
  scene.add(ship)

  /* ——— 3. Working Airport (left-side apron) ————————————————————————————— */
  const apronMat = track(new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.85 }))
  const runway = new THREE.Mesh(
    track(new THREE.BoxGeometry(5.6, 0.25, plate.depth - 4)),
    apronMat,
  )
  runway.position.set(-halfW - 3.2, -0.05, 0)
  runway.receiveShadow = true
  scene.add(runway)

  // Runway center dashes
  const dashMat = track(new THREE.MeshStandardMaterial({ color: 0xdcdad2, roughness: 0.6 }))
  for (let z = -halfD + 4; z <= halfD - 4; z += 2.6) {
    const dash = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.03, 1.2)), dashMat)
    dash.position.set(-halfW - 3.2, 0.09, z)
    scene.add(dash)
  }

  // Control tower
  const towerBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.2, 3.8, 1.2)),
    track(new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.6 })),
  )
  towerBase.position.set(-halfW - 6.8, 1.9, -halfD + 6)
  towerBase.castShadow = true
  scene.add(towerBase)

  const towerCab = new THREE.Mesh(
    track(new THREE.CylinderGeometry(1.05, 0.8, 0.75, 8)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0x5ae6c8,
        emissive: 0x1d7a68,
        emissiveIntensity: 0.65,
        roughness: 0.25,
      }),
    ),
  )
  towerCab.position.set(-halfW - 6.8, 4.1, -halfD + 6)
  scene.add(towerCab)

  // 3D LEGO-style Twin-Prop Fire/Rescue Airplane
  const plane = new THREE.Group()
  const planeYellow = track(new THREE.MeshStandardMaterial({ color: 0xf2c21a, roughness: 0.36 }))
  const planeRed = track(new THREE.MeshStandardMaterial({ color: 0xd12c24, roughness: 0.38 }))
  const planeDark = track(new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.45 }))
  const planePropMat = track(new THREE.MeshStandardMaterial({ color: 0x7b828a, roughness: 0.35 }))

  // Yellow upper fuselage + red lower belly
  const fuselageTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.28, 2.3)), planeYellow)
  fuselageTop.position.set(0, 0.08, 0)
  fuselageTop.castShadow = true
  plane.add(fuselageTop)

  const fuselageBelly = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.16, 2.2)), planeRed)
  fuselageBelly.position.set(0, -0.14, -0.04)
  plane.add(fuselageBelly)

  // Black cockpit nose frame
  const nose = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.24, 0.45)), planeDark)
  nose.position.set(0, 0.02, 1.15)
  nose.rotation.x = 0.25
  plane.add(nose)

  // High-mounted yellow wing + red wingtips
  const wings = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.1, 0.55)), planeYellow)
  wings.position.set(0, 0.24, 0.1)
  wings.castShadow = true
  plane.add(wings)

  for (const side of [-1.45, 1.45]) {
    const tip = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.1, 0.52)), planeRed)
    tip.position.set(side, 0.24, 0.1)
    plane.add(tip)
  }

  // Twin wing-mounted engines + spinning propellers
  const props: THREE.Group[] = []
  for (const side of [-0.72, 0.72]) {
    const nacelle = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.22, 0.55)), planeYellow)
    nacelle.position.set(side, 0.22, 0.28)
    plane.add(nacelle)

    const spinner = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.14, 0.16)), planeRed)
    spinner.position.set(side, 0.22, 0.6)
    plane.add(spinner)

    const propGroup = new THREE.Group()
    const b1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.65, 0.06, 0.03)), planePropMat)
    const b2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.65, 0.03)), planePropMat)
    propGroup.add(b1, b2)
    propGroup.position.set(side, 0.22, 0.62)
    plane.add(propGroup)
    props.push(propGroup)
  }

  // Red & yellow T-tail
  const vTail = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.62, 0.42)), planeYellow)
  vTail.position.set(0, 0.42, -0.98)
  vTail.rotation.x = -0.2
  plane.add(vTail)

  const hTail = new THREE.Mesh(track(new THREE.BoxGeometry(1.05, 0.08, 0.28)), planeRed)
  hTail.position.set(0, 0.72, -1.06)
  plane.add(hTail)

  // Landing gear
  for (const [gx, gz] of [
    [0, 0.85],
    [-0.36, -0.1],
    [0.36, -0.1],
  ]) {
    const wheel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8)), planeDark)
    wheel.rotation.z = Math.PI / 2
    wheel.position.set(gx, -0.28, gz)
    plane.add(wheel)
  }

  plane.position.set(-halfW - 3.2, 0.42, -halfD + 4)
  scene.add(plane)

  /* ——— 4. Occasional 3D LEGO Rescue Helicopter —————————————————————————— */
  const heli = new THREE.Group()
  const heliTeal = track(new THREE.MeshStandardMaterial({ color: 0x0d7a78, roughness: 0.38 }))
  const heliWhite = track(new THREE.MeshStandardMaterial({ color: 0xf2f4f5, roughness: 0.35 }))
  const heliLime = track(new THREE.MeshStandardMaterial({ color: 0xd9e82b, roughness: 0.35 }))
  const heliBlack = track(new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.45 }))
  const heliCanopy = track(
    new THREE.MeshStandardMaterial({
      color: 0x38d8f0,
      transparent: true,
      opacity: 0.72,
      roughness: 0.15,
    }),
  )

  // Fuselage (teal lower + white side + neon-lime top)
  const heliBody = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.36, 1.45)), heliTeal)
  heliBody.castShadow = true
  heli.add(heliBody)

  const heliMid = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 0.28, 1.05)), heliWhite)
  heliMid.position.set(0, 0.24, -0.08)
  heliMid.castShadow = true
  heli.add(heliMid)

  const heliTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.58, 0.16, 0.95)), heliLime)
  heliTop.position.set(0, 0.42, -0.15)
  heli.add(heliTop)

  // Translucent cyan cockpit canopy
  const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(0.64, 0.36, 0.65)), heliCanopy)
  canopy.position.set(0, 0.2, 0.52)
  canopy.rotation.x = 0.28
  heli.add(canopy)

  // Tail boom + neon-lime stripe + fin + shrouded tail rotor
  const heliTail = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.2, 1.35)), heliBlack)
  heliTail.position.set(0, 0.16, -1.35)
  heli.add(heliTail)

  const tailStripe = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.08, 1.1)), heliLime)
  tailStripe.position.set(0, 0.26, -1.25)
  heli.add(tailStripe)

  const tailFin = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.48, 0.3)), heliBlack)
  tailFin.position.set(0, 0.42, -1.9)
  tailFin.rotation.x = -0.25
  heli.add(tailFin)

  const tailShroud = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 12)),
    heliWhite,
  )
  tailShroud.rotation.z = Math.PI / 2
  tailShroud.position.set(0, 0.16, -2.02)
  heli.add(tailShroud)

  // Landing skids
  for (const side of [-0.4, 0.4]) {
    const skid = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.08, 1.55)), heliBlack)
    skid.position.set(side, -0.34, 0.1)
    heli.add(skid)
    for (const zOff of [-0.35, 0.4]) {
      const strut = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.2, 0.06)), heliBlack)
      strut.position.set(side * 0.85, -0.22, zOff)
      heli.add(strut)
    }
  }

  // 4-blade black main rotor
  const mainRotor = new THREE.Group()
  const blade1 = new THREE.Mesh(track(new THREE.BoxGeometry(2.7, 0.04, 0.14)), heliBlack)
  const blade2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.04, 2.7)), heliBlack)
  mainRotor.add(blade1, blade2)
  mainRotor.position.set(0, 0.56, -0.1)
  heli.add(mainRotor)

  heli.visible = false
  scene.add(heli)

  let heliTimer = 8 // first pass after ~8s, then every ~26s
  let heliFlight = -1

  return {
    tick(elapsed, dt, reducedMotion) {
      if (reducedMotion) {
        ship.position.z = halfD - 2
        plane.position.set(-halfW - 3.2, 0.32, 0)
        heli.visible = false
        return
      }

      // Gentle water shimmer
      waterMat.roughness = 0.16 + Math.sin(elapsed * 0.9) * 0.03

      // Cargo ship glides slowly along the harbor
      const shipLoop = ((elapsed * 0.55) % (plate.depth + 16)) - (halfD + 8)
      ship.position.z = shipLoop
      ship.position.y = -0.05 + Math.sin(elapsed * 1.4) * 0.04

      // Airplane takeoff & climb cycle (every 18s)
      const planeCycle = elapsed % 18
      if (planeCycle < 7) {
        const t = planeCycle / 7
        const z = -halfD + 4 + t * (plate.depth + 14)
        const lift = t > 0.45 ? Math.pow((t - 0.45) / 0.55, 1.8) * 9 : 0
        plane.visible = true
        plane.position.set(-halfW - 3.2, 0.32 + lift, z)
        plane.rotation.x = t > 0.45 ? -0.22 : 0
      } else {
        plane.visible = false
      }

      // Helicopter: rare flyby (~once every 26s)
      if (heliFlight < 0) {
        heliTimer -= dt
        if (heliTimer <= 0) {
          heliFlight = 0
          heli.visible = true
        }
      } else {
        heliFlight += dt / 9.5
        if (heliFlight >= 1) {
          heliFlight = -1
          heliTimer = 24 + Math.random() * 10
          heli.visible = false
        } else {
          const x = THREE.MathUtils.lerp(-halfW - 10, halfW + 10, heliFlight)
          const z = Math.sin(heliFlight * Math.PI) * 5 - 2
          const y = 10.5 + Math.sin(heliFlight * Math.PI * 2) * 0.8
          heli.position.set(x, y, z)
          heli.rotation.y = Math.PI / 2
          heli.rotation.z = -0.12
          mainRotor.rotation.y += dt * 28
        }
      }
    },
  }
}
