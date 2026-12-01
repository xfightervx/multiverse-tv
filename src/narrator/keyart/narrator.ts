/**
 * The narrator as authored key art (a studio model-sheet drawing, not procedural shapes). Every part is a
 * hand-placed path in stage space (1280×720), grouped by the bone it would ride on, with designed overlaps
 * (beard over the neck, sleeves over the wrists, the book over the hands) so a cutout rig can move the parts
 * without seams. Line hierarchy: character outer 4 px near-black, interior 1.5 px; furniture 2 px in a darker
 * shade of its own fill; background 1 px coloured (room.ts). Light: warm key from the lamp, upper left.
 */
export const INK = '#211517';
const OUT = 4;
const IN = 1.5;

export const PAL = {
  skin: '#e9c3a1', skinSh: '#c99a7c', blush: '#e79a8a',
  beard: '#efe9df', beardSh: '#c9c0b4',
  cardigan: '#3e6b74', cardiganSh: '#2c4f57', cardiganHi: '#5a8a92',
  shirt: '#efe4cf', shirtSh: '#cbbda4',
  pants: '#6a513e', pantsSh: '#4a372a',
  slipper: '#8a3b36', slipperSh: '#682b28', sock: '#b8aa94',
  chair: '#8c4f3e', chairSh: '#6b3a2e', chairHi: '#a8644f', chairLine: '#6a3528',
  cover: '#7a2f36', page: '#fbf1d9', pageSh: '#e2d3b2',
  lens: '#dfe9f0', frame: '#3a2a22',
};

const p = (d: string, fill: string, w = OUT, extra = '') => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"${extra}/>`;
const fp = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}" stroke="${PAL.chairLine}" stroke-width="2" stroke-linejoin="round"${extra}/>`;
const sh = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;
/**
 * Several shapes as ONE silhouette: every shape is first stroked thick in ink (an underlay), then all fills go
 * on top, so the outline runs only around the outside. Joints inside (between fingers, thumb to palm) are
 * then drawn as soft lines and highlights, not as cut lines.
 */
const merged = (ds: string[], fill: string, w = OUT) => ds.map((d) => `<path d="${d}" fill="${INK}" stroke="${INK}" stroke-width="${w * 2}" stroke-linejoin="round"/>`).join('') + ds.map((d) => `<path d="${d}" fill="${fill}"/>`).join('');
/** a soft joint: a light skin-shade crease with a warm highlight just beside it (reads as a knuckle, not a cut) */
const joint = (d: string, hi: string) => ln(d, 1.3, PAL.skinSh, ' opacity="0.85"') + ln(hi, 1.6, '#fde6d0', ' opacity="0.9"');
const ln = (d: string, w = IN, color = INK, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
/** smoothstep: 0 before a, 1 after b */
const ramp = (a: number, b: number, t: number) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
/**
 * An ink contour of varying width along one cubic [x0 y0 c1x c1y c2x c2y x1 y1] (w(t) = width), so where one part passes
 * behind another the line thins and fades into it instead of ending in a cut. Emitted as an absolute M/L polygon, so the
 * spine warp (bendSvg) still bends it.
 */
const taper = (q: number[], w: (t: number) => number, color: string = INK, extra = '', n = 24) => {
  const at = (t: number) => { const u = 1 - t; return [0, 1].map((k) => u * u * u * q[k] + 3 * u * u * t * q[2 + k] + 3 * u * t * t * q[4 + k] + t * t * t * q[6 + k]); };
  const a: string[] = [], b: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, [x, y] = at(t), [x0, y0] = at(Math.max(0, t - 0.01)), [x1, y1] = at(Math.min(1, t + 0.01));
    const d = Math.hypot(x1 - x0, y1 - y0) || 1, h = Math.max(0, w(t)) / 2, nx = (-(y1 - y0) / d) * h, ny = ((x1 - x0) / d) * h;
    a.push(`${(x + nx).toFixed(2)} ${(y + ny).toFixed(2)}`); b.unshift(`${(x - nx).toFixed(2)} ${(y - ny).toFixed(2)}`);
  }
  return sh(`M${a.join(' L ')} L ${b.join(' L ')} Z`, color, extra);
};
/** a cloth fold, in the same language as the finger joints: a soft shade crease with a warm lamp highlight beside it */
const fold = (d: string, hi: string, o = 1) => ln(d, 1.3, PAL.cardiganSh, ` opacity="${0.9 * o}"`) + ln(hi, 1.4, '#f4be72', ` opacity="${(0.4 * o).toFixed(2)}"`);

export interface KeyState {
  /** 0 open .. 1 closed (upper lid) */
  lid: number;
  /** mouth drawing */
  mouth: 'smile' | 'rest' | 'A' | 'E' | 'O' | 'M' | 'F';
  /** pupils: -1..1 (x toward camera-left .. right), y down */
  look: [number, number];
  brow: number;
}
export const REST: KeyState = { lid: 0.42, mouth: 'smile', look: [-0.15, 0.05], brow: 0 };

/** the character is drawn in its own frame and placed by this offset (centred in the chair) */
export const CHAR_DX = -42;

// ------------------------------------------------------------------ chair (behind everything)
export function chairBack(): string {
  const C = PAL;
  // scaled 0.92 about the seat, so the back sits just above his head instead of towering
  return `<g id="chair" transform="translate(500 560) scale(0.92) translate(-500 -560)">
    <ellipse cx="510" cy="612" rx="215" ry="18" fill="#0c0708" opacity="0.35"/>
    ${fp('M352 470 C 330 380 326 236 352 152 C 372 102 436 84 500 86 C 566 90 624 110 640 160 C 652 230 650 330 642 470 Z', C.chair)}
    ${sh('M600 116 C 632 140 646 190 646 260 C 646 340 642 410 640 470 L 612 470 C 618 380 620 270 600 150 Z', C.chairSh)}
    ${ln('M392 124 C 430 108 520 106 590 122', 1.5, C.chairSh)}
    ${fp('M318 330 C 300 330 292 352 300 372 L 330 470 L 372 470 L 360 360 C 356 338 340 328 318 330 Z', C.chairHi)}
    ${fp('M640 300 C 668 296 690 312 690 340 L 684 470 L 646 470 Z', C.chairSh)}
    ${fp('M336 456 L 706 444 L 712 560 L 330 566 Z', C.chair)}
    ${sh('M600 448 L 706 444 L 712 560 L 610 562 Z', C.chairSh)}
    ${fp('M340 560 L 350 612 L 370 612 L 372 562 Z', '#4a3026')}
    ${fp('M672 556 L 676 604 L 694 604 L 700 554 Z', '#4a3026')}
  </g>`;
}

// ------------------------------------------------------------------ legs: uncrossed, both thighs toward camera
/**
 * a slipper seen from above and in front (the foot points toward the viewer, toe turned a little screen-right by `t`):
 * heel counter behind the ankle, the sock dropping into the collar, the vamp in front with a moccasin seam, and only
 * a sliver of sole under the toe. Local origin = the middle of the collar; the sock's top is hidden by the trouser hem.
 */
function slipper(x: number, y: number, k: number, t: number, fill: string, dark: string): string {
  const P = (dx: number, dy: number) => `${(x + (dx + t * dy) * k).toFixed(1)} ${(y + dy * k).toFixed(1)}`;
  // soft house slipper: low heel counter, a flat vamp widest at the ball that tapers to a soft rounded toe (nearest the
  // viewer), a moccasin apron seam, a pale felt-lined throat and only a thin sliver of sole at the toe
  return `<ellipse cx="${(x + 7 * k).toFixed(1)}" cy="${(y + 33 * k).toFixed(1)}" rx="${(38 * k).toFixed(1)}" ry="${(4.5 * k).toFixed(1)}" fill="#1c0f12" opacity="0.35"/>`
    + p(`M${P(-22, 4)} C ${P(-23, -4)} ${P(-12, -7)} ${P(1, -7)} C ${P(14, -7)} ${P(25, -4)} ${P(24, 4)} Z`, dark)
    + p(`M${P(-18, -16)} L ${P(20, -16)} C ${P(21, -8)} ${P(20, -2)} ${P(21, 5)} L ${P(-19, 5)} C ${P(-18, -2)} ${P(-19, -8)} ${P(-18, -16)} Z`, PAL.sock, 2.6)
    + sh(`M${P(10, -14)} L ${P(20, -16)} C ${P(21, -8)} ${P(20, -2)} ${P(21, 5)} L ${P(12, 5)} C ${P(13, -2)} ${P(11, -8)} ${P(10, -14)} Z`, '#9c8e78')
    + ln(`M${P(-15, -6)} C ${P(-8, -4)} ${P(2, -5)} ${P(8, -7)}`, 1.2, '#9c8e78')
    + p(`M${P(-21, -1)} C ${P(-25, 4)} ${P(-29, 10)} ${P(-30, 15)} C ${P(-31, 21)} ${P(-24, 26)} ${P(-13, 30)} C ${P(-5, 33)} ${P(4, 34)} ${P(12, 34)} C ${P(22, 34)} ${P(33, 30)} ${P(39, 24)} C ${P(44, 18)} ${P(41, 10)} ${P(33, 5)} C ${P(30, 2)} ${P(26, 0)} ${P(23, -2)} C ${P(12, 4)} ${P(-10, 5)} ${P(-21, -1)} Z`, fill)
    + sh(`M${P(23, -2)} C ${P(26, 0)} ${P(30, 2)} ${P(33, 5)} C ${P(41, 10)} ${P(44, 18)} ${P(39, 24)} C ${P(35, 28)} ${P(30, 30)} ${P(24, 32)} C ${P(31, 23)} ${P(29, 12)} ${P(19, 2)} Z`, dark)
    + sh(`M${P(-24, 25)} C ${P(-18, 28)} ${P(-8, 32)} ${P(4, 34)} C ${P(14, 35)} ${P(30, 32)} ${P(38, 25)} C ${P(30, 30)} ${P(14, 32)} ${P(3, 32)} C ${P(-7, 31)} ${P(-16, 29)} ${P(-24, 25)} Z`, '#3a1816')
    + ln(`M${P(-23, 25)} C ${P(-16, 29)} ${P(-6, 32)} ${P(4, 32)} C ${P(16, 32)} ${P(30, 30)} ${P(38, 25)}`, IN, INK)
    + ln(`M${P(-18, 7)} C ${P(-20, 17)} ${P(-6, 24)} ${P(8, 24)} C ${P(22, 24)} ${P(33, 17)} ${P(30, 7)}`, IN, dark)
    + sh(`M${P(-20, 0)} C ${P(-10, 5)} ${P(12, 4)} ${P(23, -2)} C ${P(25, 0)} ${P(26, 1)} ${P(27, 2)} C ${P(14, 8)} ${P(-10, 9)} ${P(-23, 3)} Z`, '#b8735f', ' opacity="0.9"')
    + sh(`M${P(-24, 9)} C ${P(-26, 13)} ${P(-26, 17)} ${P(-24, 20)} C ${P(-21, 15)} ${P(-18, 11)} ${P(-15, 9)} C ${P(-18, 8)} ${P(-21, 8)} ${P(-24, 9)} Z`, '#b25a50', ' opacity="0.8"');
}
export function legs(): string {
  const C = PAL;
  // cel contact shadow on the seat front under both thighs (the lamp is upper left, so it falls down-right)
  const seat = sh('M484 488 C 480 514 494 536 522 550 C 540 558 556 561 572 561 L 716 556 L 712 520 C 700 534 680 540 660 544 L 618 514 L 500 474 Z', C.chairSh);
  // far leg: the thigh comes toward the camera, so only its domed knee shows past the near thigh (cross-contour + the
  // near thigh's occlusion shade); relaxed straight-cut trousers: the shin is as wide as the knee and falls nearly
  // straight to a loose hem that breaks over the sock
  const farLeg = `<g id="leg-far">
    ${seat}
    ${slipper(695, 653, 0.97, 0.2, C.slipperSh, '#4e1f1c')}
    ${p('M614 474 C 634 468 654 467 670 470 C 690 474 705 488 707 506 C 708 522 705 533 702 541 C 707 574 712 606 717 638 C 711 645 703 645 695 647 C 685 649 675 646 664 642 C 660 614 651 590 651 560 C 640 542 628 528 618 514 Z', C.pantsSh)}
    ${sh('M614 474 C 626 469 638 466 650 465 C 645 484 641 502 638 524 C 630 522 624 518 618 514 Z', '#33261c', ' opacity="0.6"')}
    ${ln('M668 473 C 680 486 685 506 681 528', IN, '#33261c')}
    ${ln('M656 558 C 670 566 688 566 702 556', IN, '#33261c')}
    ${ln('M684 574 C 690 596 692 616 689 634', IN, '#33261c')}
    ${ln('M676 630 C 688 636 702 637 714 632', IN, '#33261c')}
  </g>`;
  // near leg: thigh from the hip (tucked under the forearm) foreshortened to a rounded knee end; the relaxed shin is as
  // wide as the knee, falling straight to a loose hem that breaks over the sock
  const nearLeg = `<g id="leg-near">
    ${slipper(622, 662, 1.16, 0.1, C.slipper, C.slipperSh)}
    ${p('M500 474 C 540 466 584 470 610 483 C 628 492 639 506 640 522 C 641 536 639 546 636 552 C 640 584 646 616 651 645 C 645 652 637 653 627 654 C 615 656 603 655 592 650 C 588 622 579 596 577 566 C 556 554 534 540 512 528 C 490 516 484 488 500 474 Z', C.pants)}
    ${sh('M494 477 C 508 472 526 471 542 474 C 526 474 510 476 496 480 Z', '#f4be72', ' opacity="0.7"')}
    <!-- the thigh turns: a lit top plane from the hip that widens over the knee dome, a soft plane break under it, and the
         knee overlapping the top of the shin -->
    ${sh('M492 490 C 530 484 580 484 608 488 C 624 492 634 502 638 516 C 634 523 626 526 617 524 C 604 519 584 512 560 508 C 538 505 516 503 497 503 Z', '#7b604a', ' opacity="0.85"')}
    ${ln('M500 503 C 522 503 544 505 562 508 C 586 512 604 519 617 524 C 626 526 634 523 638 516', 1.3, C.pantsSh, ' opacity="0.9"')}
    ${ln('M612 493 C 624 498 632 506 634 513', 1.6, '#f4be72', ' opacity="0.3"')}
    ${ln('M604 548 C 614 554 626 554 635 548', 1.4, C.pantsSh)}
    ${sh('M630 553 C 632.5 553 634.5 552.5 636 552 C 640 584 646 616 651 645 C 649 648.5 646.5 650.5 644 651.5 C 640 620 635 588 630 558 Z', '#584332')}
    ${sh('M626 499 C 634 507 640 515 640 522 C 640 534 638 545 636 552 C 632 553 627 553 623 552 C 632 538 634 516 626 499 Z', C.pantsSh, ' opacity="0.8"')}
    ${ln('M506 484 C 512 492 514 502 511 512', IN, C.pantsSh)}
    ${ln('M528 489 C 550 492 572 498 590 508', IN, C.pantsSh)}
    ${ln('M579 566 C 592 575 608 575 621 566', IN, C.pantsSh)}
    ${ln('M602 582 C 607 602 609 620 606 640', IN, C.pantsSh)}
    ${ln('M598 634 C 610 641 630 642 646 634', IN, C.pantsSh)}
    ${ln('M614 655 L 618 646', IN, C.pantsSh)}
  </g>`;
  return farLeg + nearLeg;
}

// ------------------------------------------------------------------ torso (cardigan over a shirt, V-neck)
export function torso(): string {
  const C = PAL;
  return `<g id="torso">
    ${sh('M492 372 C 496 352 506 342 522 338 L 640 332 C 676 340 698 372 700 410 C 702 438 694 460 680 470 C 668 478 657 485 647 491 L 621 494 C 596 496 540 497 488 498 C 481 456 484 404 492 372 Z', C.cardigan)}
    <!-- near side turning into the armpit: the band grows in below the shoulder, so cap and chest read as one cloth -->
    ${sh('M490 398 C 485 428 483 462 488 498 L 500 497 C 496 464 495 432 497 414 C 495 406 493 401 490 398 Z', C.cardiganSh)}
    ${sh('M504 362 C 510 350 518 344 530 342 C 518 352 510 362 506 376 Z', C.cardiganHi)}
    <!-- outline: full weight round the top, far side and hem; down the near edge (over the sleeve) it thins to a soft
         seam crease and fades out at the shoulder, then swells back in where the edge meets the arm's silhouette -->
    ${ln('M502.5 349 C 507.5 343.5 514 340 522 338 L 640 332 C 676 340 698 372 700 410 C 702 438 694 460 680 470 C 668 478 657 485 647 491 L 621 494 C 596 496 540 497 488 498', OUT)}
    ${taper([488, 498, 481, 456, 484, 404, 492, 372], () => 1.5, C.cardiganSh)}${taper([492, 372, 494, 362, 497.5, 354.5, 502.5, 349], () => 1.5, C.cardiganSh)}
    ${taper([488, 498, 481, 456, 484, 404, 492, 372], (t) => 4 - 2.4 * ramp(0.38, 0.56, t) - 1.6 * ramp(0.64, 0.84, t))}
    ${taper([492, 372, 494, 362, 497.5, 354.5, 502.5, 349], (t) => 4 * ramp(0.25, 1, t))}
    ${ln('M506 351 C 501 359 498 368 497 380', 1.6, '#f4be72', ' opacity="0.35"')}
    ${sh('M664 352 C 690 370 702 404 700 430 C 698 452 692 462 680 470 C 670 477 660 483 651 488.5 C 670 450 678 400 664 352 Z', C.cardiganSh)}
    <!-- the beard's cast shadow on the chest (lamp upper left, so it falls down-right): the scalloped bottom edge, offset -->
    ${sh('M526 346 C 536 352 545 355 552 358 C 558 368 564 376 571 383 C 573 378 577 376 582 379 C 587 386 593 392 601 399 C 603 393 607 389 613 388 C 616 389 619 390 623 391 C 624 386 627 382 631 378 C 640 368 648 356 652 342 L 654 356 C 648 376 640 388 631 398 C 627 402 624 406 623 411 C 619 410 616 409 613 408 C 607 409 603 413 601 419 C 593 412 587 406 582 399 C 577 396 573 398 571 403 C 564 396 558 388 552 378 C 545 375 536 366 527 353 Z', C.cardiganSh)}
    ${ln('M684 360 C 696 380 701 404 699 430', 2, '#7f93c8', ' opacity="0.5"')}
    <!-- V-neck with the shirt inside, mostly under the beard -->
    ${p('M572 336 L 642 334 L 616 420 Z', C.shirt, 2.2)}
    ${sh('M630 336 L 642 334 L 616 420 L 612 410 Z', C.shirtSh)}${sh('M601.5 392 L 624.5 392 L 622.3 399 L 605 399 Z', C.shirtSh)}
    ${ln('M572 336 L 616 420 L 642 334', 2.2, C.cardiganSh)}
    <!-- open front: the near panel's button band runs down from the V to the one button at the belly; below it the panels
         part over the shirt and belt. Knit hem bands sit in shade where the belly turns under onto the lap -->
    ${sh('M489 489 C 540 488.5 596 487 622.5 485.5 L 621 494 C 596 496 540 497 488 498 Z M641 485 C 655 478 669 469.5 684 461 L 680 470 C 668 478 657 485 647 491 Z', C.cardiganSh, ' opacity="0.55"')}
    ${fold('M636 475 C 645 471 655 469 665 469', 'M636 472.5 C 645 468.5 655 466.5 665 466.5', 0.8)}${fold('M624 476 C 616 475 608 476 600 478', 'M624 473.5 C 616 472.5 608 473.5 600 475.5', 0.7)}
    ${p('M630 479 L 647 491 L 621 494 Z', C.shirt, IN)}${sh('M630 479 L 647 491 L 641 491.5 Z', C.shirtSh)}
    ${sh('M623.5 487 L 639.5 485 L 647 491 L 621 494 Z', '#4a3020')}${sh('M630 486.6 L 635 486 L 635.6 491.6 L 630.4 492.2 Z', '#c9a25a')}
    ${ln('M606 412 C 614 436 620 458 624 478', IN, C.cardiganSh)}
    ${ln('M616 420 C 622 440 627 460 630 478 C 627 484 624 489 621 494 M630 478 C 635 483 641 487 647 491', IN)}
    <circle cx="627.5" cy="477" r="3.6" fill="${C.beard}" stroke="${INK}" stroke-width="1.5"/>
    ${ln('M489 489 C 540 488.5 596 487 622.5 485.5 M641 485 C 655 478 669 469.5 684 461', IN, C.cardiganSh)}
    ${ln('M498 490.0 L 497 496.2 M507 489.7 L 506 495.9 M516 489.5 L 515 495.7 M525 489.3 L 524 495.4 M534 489.0 L 533 495.1 M543 488.8 L 542 494.8 M552 488.5 L 551 494.6 M561 488.3 L 560 494.3 M570 488.1 L 569 494.0 M579 487.8 L 578 493.8 M588 487.6 L 587 493.5 M597 487.4 L 596 493.2 M606 487.1 L 605 493.0 M615 486.9 L 614 492.7 M649 481.7 L 648 488.2 M657 477.3 L 656 483.1 M665 472.8 L 664 478.1 M673 468.3 L 672 473.0', 1, C.cardiganSh, ' opacity="0.8"')}
  </g>`;
}

// ------------------------------------------------------------------ far arm: upper arm down the far side, elbow out, forearm toward the viewer
/**
 * The far sleeve as one piece behind the torso: the upper arm rolls off the shoulder and hangs a little out past the
 * torso's far edge (elbows out, like the near arm on the chair arm), then the forearm comes toward the viewer, heavily
 * foreshortened, straight down into the cuff (drawn with the book, over the far hand's wrist). Its inner contour stays
 * behind the torso and the hand, so only the outside of the arm is inked; the elbow bend is a fold, not a cut.
 */
export function farArm(): string {
  const C = PAL;
  return `<g id="arm-far">
    ${p('M640 340 C 668 338 692 352 703 377 C 712 398 724 414 731 428 C 737 440 739 450 738 460 L 714 468 C 706 458 701 448 697 436 C 690 406 668 380 652 366 C 644 358 638 350 640 340 Z', C.cardiganSh)}
    <!-- core shadow down the outside of the arm, away from the lamp; a bounce of chair-red light on the very edge -->
    ${sh('M704 384 C 713 402 724 417 730 430 C 735 441 737 450 736 459 L 729 459 C 730 448 727 437 721 426 C 714 413 707 400 704 384 Z', '#24434a', ' opacity="0.75"')}
    ${ln('M708 392 C 716 406 726 420 732 433', 1.4, '#a8644f', ' opacity="0.35"')}
    <!-- the elbow: the sleeve bunches where the forearm turns toward us -->
    ${fold('M715 428 C 721 431 727 432 732 431', 'M714 425 C 720 428 726 429 731 428', 0.6)}
    ${fold('M712 436 C 718 440 724 441 730 440', 'M711 433 C 717 437 723 438 729 437', 0.45)}
    ${ln('M704 400 C 708 410 711 418 714 425', 1.2, C.cardigan, ' opacity="0.6"')}
  </g>`;
}

export function head(s: KeyState = REST): string {
  const C = PAL;
  // lid 1 = the upper lid's midline meets the raised lower lid (crest at cy + 0.42 ry), so a blink closes exactly
  // the upper lid rides with the gaze (lower when looking down, as real lids do); a full blink still closes
  // wide lids never fully bare the iris top (a soft floor below the rest opening, so lid 0 reads alert, not startled)
  const lid0 = s.lid < REST.lid ? 0.2 + s.lid * ((REST.lid - 0.2) / REST.lid) : s.lid;
  const lid = Math.min(1, Math.max(0, lid0 + (1 - lid0) * 0.3 * (s.look[1] - REST.look[1])));
  // linked acting, all zero at rest: wide eyes and a smiling raised brow push the cheek (and lower lid) up a touch
  const wide = Math.max(0, REST.lid - s.lid) / REST.lid, up = s.mouth === 'smile' ? Math.max(0, s.brow) : 0;
  const lidY = (cy: number, ry: number) => cy - ry + 1.51 * ry * lid;
  /** out = side of the outer corner (-1 camera-left, +1 camera-right): the upper lid droops there (kind, sleepy) */
  const eye = (cx: number, cy: number, rx: number, ry: number, id: string, out: number) => {
    const ly = lidY(cy, ry);
    const px = cx + s.look[0] * rx * 0.42, py = cy + 2 + s.look[1] * ry * 0.3;
    const xl = cx - rx - 2, xr = cx + rx + 2;
    const yOut = ly + ry * 0.3, yIn = ly + ry * 0.06, yc = ly - ry * 0.36, xc = cx - out * rx * 0.15;
    const yl = out < 0 ? yOut : yIn, yr = out < 0 ? yIn : yOut;
    // lower lid: the smiling cheek pushes it up into a soft arch; drawn under the upper lid, so a blink hides it
    const lb = cy + ry * (0.66 - 0.08 * up - 0.06 * wide), lt = cy + ry * (0.18 - 0.14 * up - 0.12 * wide);
    return `<clipPath id="${id}"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/></clipPath>
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fffdf7"/>
      <g clip-path="url(#${id})">
        <ellipse cx="${px}" cy="${py}" rx="${rx * 0.56}" ry="${ry * 0.62}" fill="#2a1c1a"/>
        <circle cx="${px + rx * 0.2}" cy="${py - ry * 0.1}" r="${rx * 0.14}" fill="#fff"/><circle cx="${px - rx * 0.2}" cy="${py + ry * 0.2}" r="${rx * 0.07}" fill="#fff" opacity="0.8"/>
        <path d="M${xl} ${cy + ry + 2} L ${xl} ${lb} Q ${cx} ${lt} ${xr} ${lb} L ${xr} ${cy + ry + 2} Z" fill="${C.skin}"/>
        ${ln(`M${xl} ${lb} Q ${cx} ${lt} ${xr} ${lb}`, 1.5, C.skinSh)}
        <path d="M${xl} ${cy - ry - 2} L ${xr} ${cy - ry - 2} L ${xr} ${yr} Q ${xc} ${yc} ${xl} ${yl} Z" fill="${C.skin}"/>
      </g>
      ${ln(`M${cx - rx} ${yl - ry * 0.03} Q ${xc} ${yc - ry * 0.02} ${cx + rx} ${yr - ry * 0.03}`, 2.8)}
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${INK}" stroke-width="1.4" opacity="${(0.45 * (1 - s.lid)).toFixed(2)}"/>`;
  };
  const by = -s.brow * 7;
  /** brow acting on top of the lift: w = 1 at the inner (nose-side) end, 0 at the outer tail. Raised: the inner ends
   *  climb more than the tails and the arch rounds up (interest). Lowered: the inner ends sink and gather toward the
   *  nose while the tails droop a little, a soft concentration, never a scowl. Exactly zero at brow 0. */
  const brw = (svg: string) => !s.brow ? svg : svg.replace(/ d="([^"]*)"/g, (_, d: string) => ` d="${d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_m: string, x: string, y: string) => {
    const X = +x, near = X < 597, w = Math.min(1, Math.max(0, near ? (X - 533) / 57 : (641 - X) / 40)), b = s.brow;
    const dy = b > 0 ? -b * (8 * w * w + 4 * Math.sin(Math.PI * w)) : -b * (12 * w * w + 2.5 * (1 - w));
    const dx = b < 0 ? -b * 6 * w * w * (near ? 1 : -1) : 0;
    return `${(X + dx).toFixed(1)} ${(+y + dy).toFixed(1)}`;
  })}"`);
  /** a brush stroke: pointed at both ends, w wide in the middle (ink that tapers, never a constant-width wire) */
  const strand = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number, fill: string = PAL.beardSh, extra = '') => {
    const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = (-(y1 - y0) / L) * w, ny = ((x1 - x0) / L) * w;
    return sh(`M${x0} ${y0} Q ${(cx + nx).toFixed(1)} ${(cy + ny).toFixed(1)} ${x1} ${y1} Q ${(cx - nx).toFixed(1)} ${(cy - ny).toFixed(1)} ${x0} ${y0} Z`, fill, extra);
  };
  /** lower lip under an open mouth: a soft lip tint and the beard's shade crease below it, as on the smile */
  const lip = (y: number, hw: number) => sh(`M${606 - hw} ${y} Q 606 ${y + 5} ${606 + hw} ${y} Q 606 ${y + 2.5} ${606 - hw} ${y} Z`, '#c97a76', ' opacity="0.8"') + ln(`M${606 - hw + 1} ${y + 4} Q 606 ${y + 7.5} ${606 + hw - 1} ${y + 4}`, 1.3, PAL.beardSh);
  /** crown 3.5% smaller about the eye line (y 246) and the brow front (x 640), easing in above the eye line so the
   *  skull contour stays continuous where it meets the hair, ear and cheek (shortens the dome's depth) */
  const crown = (d: string) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (m, x: string, y: string) => {
    const X = +x, Y = +y;
    if (Y >= 246) return m;
    const t = Math.min(1, (246 - Y) / 40);
    return `${(640 - (640 - X) * (1 - 0.035 * t)).toFixed(1)} ${(246 - (246 - Y) * 0.965).toFixed(1)}`;
  });
  // mouth drawings, all at (606, 318), on the face centre line under the moustache
  const mouths: Record<KeyState['mouth'], string> = {
    smile: p('M587 314 Q 605 331 623 313 Q 605 322 587 314 Z', '#45191c', 2.3) + sh('M596 324 Q 605 329.5 614 324 Q 605 327 596 324 Z', '#c97a76', ' opacity="0.9"') + ln('M597 328.5 Q 605 332.5 613 328.5', 1.4, '#a89d90') + ln('M586 312 Q 585 315 587 316 M624 311 Q 625 314 623 315', 1.5, INK, ' opacity="0.6"'),
    rest: ln('M594 318 Q 606 322 620 317', 2.2),
    M: ln('M593 318 Q 606 320 620 318', 2.8),
    A: p('M594 314 Q 606 312 620 314 Q 618 330 606 332 Q 594 330 594 314 Z', '#3a1418', 2.2) + sh('M598 328 Q 606 322 614 328 Q 606 331.5 598 328 Z', '#8e3a3e') + lip(331, 9),
    E: p('M592 314 Q 606 312 622 314 Q 618 324 606 325 Q 594 324 592 314 Z', '#3a1418', 2.2) + sh('M596 315 L 618 315 L 616 318 L 598 318 Z', '#f6efe2') + lip(324.5, 10),
    O: p('M598 314 Q 606 310 614 314 Q 616 326 606 328 Q 596 326 598 314 Z', '#3a1418', 2.2) + lip(327.5, 6),
    // F: upper teeth resting on the lower lip, which curls up over them (reads apart from E's open smile)
    F: p('M595 315 Q 606 313 619 315 Q 617 320 606 320.5 Q 597 320 595 315 Z', '#3a1418', 2) + sh('M597 315.5 L 617 315.5 L 616 318.8 L 598 318.8 Z', '#f6efe2') + p('M594 320 Q 606 316.5 620 320 Q 614 325.5 606 325.5 Q 598 325.5 594 320 Z', '#c97a76', 1.8) + ln('M598 329 Q 606 332 614 329', 1.3, PAL.beardSh),
  };
  return `<g id="head">
    <!-- skull: bald dome, 3/4 toward camera-right -->
    ${p(crown('M518 332 C 504 318 496 302 492 284 C 480 262 474 230 484 200 C 498 166 534 148 574 149 C 612 150 638 166 645 194 C 649 210 649 220 645 228 C 632 236 628 250 636 264 C 648 272 652 282 648 292 L 640 300 L 520 336 Z'), C.skin)}
    ${sh(crown('M596 152 C 622 156 641 171 645 194 C 648 211 647 222 642 230 C 636 224 634 214 632 202 C 628 180 616 164 596 152 Z'), C.skinSh, ' opacity="0.6"')}
    ${sh('M636 264 C 648 272 652 282 648 292 L 640 298 C 642 286 641 274 636 264 Z', C.skinSh, ' opacity="0.6"')}
    ${sh(crown('M518 186 C 534 168 558 159 586 160 C 566 165 546 175 532 191 C 527 196 520 195 518 186 Z'), '#fff4e6', ' opacity="0.55"')}
    <ellipse cx="597.5" cy="166.9" rx="5" ry="2.2" fill="#fffaf2" opacity="0.85" transform="rotate(-6 597.5 166.9)"/>
    ${crown(strand(494, 192, 478, 232, 490, 280, 3.4, '#f6c88a', ' opacity="0.8"'))}
    ${crown(strand(634, 172, 645, 188, 644, 212, 2.4, '#8a9dcc', ' opacity="0.5"'))}
    ${ln(crown('M576 188 Q 598 183 620 187'), 1.7, '#b4846a', ' opacity="0.85"')}${ln(crown('M584 197 Q 599 194 613 197'), 1.5, '#b4846a', ' opacity="0.75"')}
    ${sh('M492 288 C 496 304 502 320 512 336 L 534 330 C 532 314 526 302 516 296 C 508 298 500 296 492 288 Z', C.skinSh, ' opacity="0.6"')}
    <!-- white hair over the ear, wispy -->
    <!-- tuft sits behind and above the ear; its front tip tucks under the ear top -->
    <!-- side hair as a soft horseshoe (as in every elder reference): rounded locks combed back from the temple,
         round the skull behind the ear and down to the nape; each lock ends in a gentle curl, not a spike -->
    ${p('M518 238 C 512 226 498 220 486 225 C 476 229 468 240 468 253 C 468 260 471 264 475 264 C 467 269 463 279 465 288 C 467 296 473 300 479 299 C 473 306 475 316 483 320 C 489 324 495 324 499 321 C 501 326 505 330 509 331 C 510 322 510 310 511 300 L 517 288 Z', C.beard, 2.8)}
    ${sh('M511 300 C 506 304 498 310 490 311 C 482 310 477 304 479 299 C 485 303 494 302 500 296 C 506 290 512 286 517 288 Z', C.beardSh, ' opacity="0.7"')}
    ${sh('M475 264 C 482 268 494 266 504 258 L 515 262 C 506 274 490 280 478 276 C 472 274 470 268 475 264 Z', C.beardSh, ' opacity="0.45"')}
    ${strand(512, 234, 490, 228, 474, 250, 1.2, '#aea597')}${ln('M474 250 Q 472 257 477 259', 1.2, '#aea597')}
    ${strand(508, 252, 484, 260, 472, 282, 1.2, '#aea597')}${ln('M472 282 Q 472 290 478 291', 1.2, '#aea597')}
    ${strand(507, 284, 488, 296, 484, 312, 1.1, '#aea597')}${ln('M484 312 Q 487 318 493 317', 1.1, '#aea597')}${strand(500, 240, 482, 244, 476, 262, 0.8, '#aea597', ' opacity="0.7"')}
    ${strand(509, 231, 492, 226, 480, 238, 1.4, '#fffaf2', ' opacity="0.9"')}${strand(502, 258, 485, 266, 478, 280, 1, '#fffaf2', ' opacity="0.7"')}
    <!-- ear (centre ≈ 0.12 of head depth from the skull back; top ≈ 0.09 H above the eye line, as in the references) -->
    ${p('M516 236 C 509 225 492 226 489 247 C 487 263 492 277 499 284 C 505 293 518 293 522 284 Z', C.skin, 2.6)}
    ${sh('M512 241 C 503 246 499 259 503 272 C 506 281 514 286 520 284 L 518 249 Z', C.skinSh, ' opacity="0.65"')}
    ${strand(508, 241, 497, 261, 510, 281, 1.2, INK, ' opacity="0.55"')}
    ${strand(496, 236, 489, 252, 493, 270, 1.1, '#fde6d0', ' opacity="0.8"')}
    <!-- beard: one silhouette from ear to chin, scalloped, over the neck and onto the chest -->
    ${sh('M522 262 C 504 290 496 324 526 346 C 536 352 545 355 552 358 C 558 368 564 376 571 383 C 573 378 577 376 582 379 C 587 386 593 392 601 399 C 603 393 607 389 613 388 C 616 389 619 390 623 391 C 624 386 627 382 631 378 C 640 368 648 356 652 342 C 656 326 657 304 650 290 Q 646 296 638 298 Q 630 300 622 302 L 590 304 Q 580 302 570 298 Q 560 294 552 288 Q 544 280 536 274 Q 528 268 522 262 Z', '#e9e2d5')}
    <!-- far-side beard shade as hair turning away: a lighter first step, then the core shade whose inner edge breaks
         into downward locks along the hair flow, and tapered shade strands combing into the lit beard -->
    ${sh('M634 302 C 652 300 657 318 653 338 C 649 354 641 368 631 378 C 627 382 624 386 623 391 C 619 390 616 389 613 388 L 609.5 388 Q 605.5 379 614.5 372 Q 610.5 361 619.5 354 Q 615.5 343 624.5 336 Q 620.5 325 628.5 318 Q 625.5 308 630.5 302 Z', '#d8d2c9')}
    ${sh('M634 302 C 652 300 657 318 653 338 C 649 354 641 368 631 378 C 627 382 624 386 623 391 C 619 390 616 389 613 388 Q 609 379 618 372 Q 614 361 623 354 Q 619 343 628 336 Q 624 325 632 318 Q 629 308 634 302 Z', '#b9b5b4')}
    ${strand(621, 352, 612, 364, 609, 384, 1.2, '#b9b5b4')}${strand(626, 330, 613, 346, 608, 370, 1.2, '#b9b5b4')}${strand(633, 312, 628, 327, 623, 340, 1, '#b9b5b4', ' opacity="0.85"')}
    ${sh('M556 362 C 566 372 580 380 596 388 C 600 392 601 396 601 399 C 594 393 587 386 582 379 C 577 376 573 378 571 383 C 564 376 559 369 556 362 Z', C.beardSh, ' opacity="0.7"')}
    ${strand(530, 280, 529, 302, 540, 324, 1.6)}${strand(541, 300, 546, 324, 561, 346, 1.8)}${strand(557, 312, 562, 338, 577, 362, 1.8)}${strand(551, 336, 558, 354, 569, 372, 1.3)}
    ${strand(579, 336, 585, 356, 594, 378, 1.7)}${strand(598, 340, 601, 362, 603, 388, 1.8)}${strand(588, 356, 591, 370, 596, 384, 1.2)}${strand(610, 340, 612, 358, 611, 380, 1.4)}
    ${strand(628, 316, 631, 340, 624, 366, 1.6, '#aea597')}${strand(641, 306, 645, 324, 640, 348, 1.4, '#aea597')}${strand(618, 352, 621, 366, 617, 382, 1.2, '#aea597')}
    ${strand(537, 288, 538, 308, 547, 330, 1.5, '#fffaf2', ' opacity="0.9"')}${strand(566, 324, 571, 344, 582, 362, 1.5, '#fffaf2', ' opacity="0.85"')}
    ${ln('M522 262 C 504 290 496 324 526 346 C 536 352 545 355 552 358 C 558 368 564 376 571 383 C 573 378 577 376 582 379 C 587 386 593 392 601 399 C 603 393 607 389 613 388 C 616 389 619 390 623 391 C 624 386 627 382 631 378 C 640 368 648 356 652 342 C 656 326 657 304 650 290', OUT)}
    ${ln('M650 290 Q 646 296 638 298 Q 630 300 622 302 M590 304 Q 580 302 570 298 Q 560 294 552 288 Q 544 280 536 274 Q 528 268 522 262', 1.6, C.beardSh)}
    <!-- sideburn: the side hair continues down in front of the ear and melts into the beard, so hair and beard read as one
         horseshoe (every elder reference); soft beard-shade edge toward the cheek, like the beard's own top edge -->
    ${sh('M516 236 C 523 234 529 239 531 247 C 533 255 533 263 538 275 L 530 271 L 523 266 C 521 256 519 246 516 236 Z', C.beard)}
    ${ln('M516 236 C 523 234 529 239 531 247 C 533 255 533 263 538 275', 1.6, C.beardSh)}
    ${strand(520, 240, 525, 252, 527, 266, 0.9, '#aea597')}${strand(524, 238, 528, 248, 531, 262, 0.8, '#fffaf2', ' opacity="0.9"')}
    <!-- cheek + blush -->
    <g${up ? ` transform="translate(0 ${(-4 * up).toFixed(2)})"` : ''}><ellipse cx="562" cy="277" rx="15" ry="8" fill="${C.blush}" opacity="${0.5 + 0.25 * up}"/>
    <ellipse cx="567" cy="274" rx="4.5" ry="2" fill="#fff4e6" opacity="0.6"/>
    <ellipse cx="637" cy="276" rx="7" ry="5" fill="${C.blush}" opacity="0.45"/></g>
    <!-- mouth then moustache over the upper lip -->
    <!-- cast shadow under the moustache, in strand language: a soft outer falloff, then the core shade whose lower edge
         breaks into hanging locks, and a few tapered shade strands combing down into the beard -->
    ${sh('M558 326 C 566 324 574 320 582 318 Q 606 312 630 318 C 633 322 634 326 633 330 Q 632 339 627 343 Q 621 343 614 347 Q 607 346 599 350 Q 593 346 585 347 Q 578 343 570 342 Q 563 336 558 326 Z', C.beardSh, ' opacity="0.3"')}
    ${sh('M558 326 C 566 324 574 320 582 318 Q 606 312 630 318 C 633 322 634 326 633 330 Q 631 336 627 340 Q 625 336 620 338 Q 617 342 613 344 Q 610 340 606 341 Q 603 346 599 346 Q 597 341 592 341 Q 588 345 584 343 Q 581 338 576 337 Q 571 339 568 336 Q 565 331 558 326 Z', C.beardSh, ' opacity="0.75"')}
    ${strand(613, 342, 614, 350, 611, 358, 1, C.beardSh, ' opacity="0.8"')}${strand(599, 344, 598, 353, 600, 362, 1.1, C.beardSh, ' opacity="0.8"')}${strand(584, 341, 582, 349, 584, 356, 0.9, C.beardSh, ' opacity="0.7"')}${strand(626, 338, 628, 345, 626, 351, 0.8, C.beardSh, ' opacity="0.65"')}
    ${mouths[s.mouth]}
    <!-- eyes behind round spectacles -->
    <!-- the far lens breaks the head outline (as in every 3/4 reference): its inside is filled, so the skull's
         contour stops at the lens rim instead of running across the eye -->
    <ellipse cx="617" cy="247" rx="15" ry="20" fill="${C.skin}"/>
    ${eye(567, 246, 14, 16, 'kn1', -1)}${eye(617, 245, 10, 15, 'kn2', 1)}
    ${ln('M541 254 Q 537 257 535 261', 1.2, C.skinSh)}${ln('M541 248 Q 537 248 534 250', 1.1, C.skinSh, ' opacity="0.8"')}
    ${`<circle cx="566" cy="248" r="22" fill="${C.lens}" fill-opacity="0.07" stroke="${C.frame}" stroke-width="2.8"/>`}
    ${`<ellipse cx="617" cy="247" rx="16" ry="21" fill="${C.lens}" fill-opacity="0.07" stroke="${C.frame}" stroke-width="2.8"/>`}
    ${ln('M588 246 Q 594.5 240 601 246', 2.6, C.frame)}${ln('M544 244 L 514 249', 2.4, C.frame)}
    ${strand(551, 240, 554, 231, 564, 230, 1.6, '#ffffff', ' opacity="0.75"')}<circle cx="569" cy="231" r="1.2" fill="#fff" opacity="0.7"/>${strand(578, 262, 583, 258, 585, 252, 1, '#ffffff', ' opacity="0.45"')}
    ${strand(605, 238, 608, 231, 615, 229, 1.2, '#ffffff', ' opacity="0.65"')}${strand(625, 260, 628, 256, 629, 251, 0.8, '#ffffff', ' opacity="0.4"')}
    <!-- bushy brows -->
    <!-- brows: locks of tapered strands growing from the nose side, the outer tails drooping (kind, never worried) -->
    ${brw(p(`M590 ${226 + by} C 595 ${224 + by} 596 ${216 + by} 590 ${213 + by} C 585 ${211 + by} 579 ${211 + by} 574 ${211 + by} C 569 ${208 + by} 562 ${207 + by} 556 ${209 + by} C 549 ${211 + by} 544 ${215 + by} 541 ${220 + by} C 537 ${225 + by} 534 ${231 + by} 533 ${237 + by} C 537 ${234 + by} 541 ${232 + by} 546 ${231 + by} C 553 ${226 + by} 562 ${223 + by} 572 ${223 + by} C 581 ${223 + by} 586 ${226 + by} 590 ${226 + by} Z`, C.beard, 2.6))}
    ${brw(sh(`M546 ${231 + by} C 553 ${226 + by} 562 ${223 + by} 572 ${223 + by} C 581 ${223 + by} 586 ${226 + by} 590 ${226 + by} C 588 ${221 + by} 580 ${219 + by} 570 ${219 + by} C 560 ${219 + by} 551 ${223 + by} 546 ${231 + by} Z`, C.beardSh, ' opacity="0.55"'))}
    ${brw(strand(589, 219 + by, 566, 211 + by, 539, 232 + by, 1.1, '#aea597') + strand(582, 223 + by, 562, 218 + by, 549, 227 + by, 1, '#aea597') + ln(`M590 ${216 + by} Q 584 ${216 + by} 578 ${215 + by}`, 1, '#aea597'))}
    ${brw(strand(584, 215 + by, 568, 209 + by, 552, 214 + by, 1.4, '#fffaf2', ' opacity="0.9"'))}
    ${brw(p(`M601 ${226 + by} C 598 ${222 + by} 600 ${215 + by} 606 ${213 + by} C 610 ${212 + by} 613 ${212 + by} 616 ${211 + by} C 624 ${209 + by} 632 ${212 + by} 637 ${218 + by} C 640 ${223 + by} 641 ${228 + by} 641 ${234 + by} C 638 ${231 + by} 635 ${230 + by} 633 ${229 + by} C 626 ${225 + by} 616 ${223 + by} 608 ${224 + by} C 604 ${224 + by} 602 ${226 + by} 601 ${226 + by} Z`, C.beard, 2.6))}
    ${brw(sh(`M633 ${229 + by} C 626 ${225 + by} 616 ${223 + by} 608 ${224 + by} C 604 ${224 + by} 602 ${226 + by} 601 ${226 + by} C 606 ${221 + by} 618 ${220 + by} 627 ${222 + by} C 634 ${224 + by} 638 ${228 + by} 640 ${232 + by} Z`, C.beardSh, ' opacity="0.7"'))}
    ${brw(strand(604, 221 + by, 624, 213 + by, 638, 230 + by, 1, '#aea597'))}
    ${brw(strand(608, 216 + by, 618, 211 + by, 630, 214 + by, 1.1, '#fffaf2', ' opacity="0.85"'))}
    ${s.brow > 0 ? ln(crown('M574 188 Q 598 183 622 187'), 1.6, C.skinSh, ` opacity="${Math.min(1, 1.4 * s.brow).toFixed(2)}"`) + ln(crown('M582 197 Q 599 194 615 197'), 1.4, C.skinSh, ` opacity="${Math.min(1, 1.4 * s.brow).toFixed(2)}"`) + ln(crown('M580 178 Q 599 174 618 178'), 1.2, C.skinSh, ` opacity="${Math.min(0.8, 1.6 * s.brow - 0.3).toFixed(2)}"`) : ''}
    ${s.brow < 0 ? ln('M594 222 Q 595.5 216 595 210', 1.2, C.skinSh, ` opacity="${Math.min(0.9, -3 * s.brow).toFixed(2)}"`) : ''}
    <!-- bulb nose, 3/4: the bridge rises from between the lenses and swells into a soft lopsided bulb (fuller toward
         the turn); the near wing is its own lobe with a crease, the far wing tucks against the far cheek, and the
         moustache (drawn next) grows over the underside, so no skin band separates nose and hair -->
    ${sh('M 626.5 271 C 633.5 275 638 285 634.5 293 C 632 287 628.5 282 625 280 Z', C.skinSh, ' opacity="0.5"')}
    <!-- far wing: a soft swell folding out of the bulb, no closed outline; its contour is a tapered stroke that melts into the bulb -->
    ${sh('M626 280 C 631 282 633.5 286.5 633 291 C 632.5 294.5 629 297 624 297 Z', C.skin)}
    ${sh('M629.5 286 C 631.5 288 632 291 630.5 294 C 629 295.5 627 296.5 625 296.5 C 628 294 629.5 290 629.5 286 Z', C.skinSh, ' opacity="0.6"')}
    ${strand(627.5, 281.5, 636, 289, 626.5, 298, 1.5, INK)}
    ${sh('M 595.5 249 L 601.5 249 Q 604 258 606.5 265 C 613.5 259 626.5 263 629.5 277 C 632 289 625 298 615.5 299 Q 608.5 300 604 298 C 598 296 592 292 592 285 C 592 279 596 276 601.5 277 C 599 270 597 260 595.5 249 Z', C.skin)}
    ${sh('M 624 270 C 630 277 631 289 625 295 C 619.5 299 611 299 605 296 C 613.5 295 622.5 290 625 282 C 626 278 626 274 624 270 Z', C.skinSh, ' opacity="0.7"')}
    ${ln('M 596 250 Q 593.5 262 596 274', 1.5, C.skinSh)}
    ${strand(599.5, 250, 604, 258, 607.5, 266, 1.3, INK)}
    ${ln('M 606.5 266 C 613.5 259 626.5 263 629.5 277 C 632 289 625 298 615.5 299', 2.6)}
    ${ln('M605 296 C 598 295.5 592 292.5 592 287', 2.3)}${strand(592, 288.5, 592, 278, 600, 277.5, 1.4, INK)}${strand(602.5, 279.5, 607, 284, 604.5, 290.5, 0.8, INK, ' opacity="0.7"')}${ln('M 606 268 Q 601.5 272 601.5 276', 1.2, C.skinSh, ' opacity="0.8"')}
    ${strand(614.5, 292, 619.5, 291, 622.5, 286, 1.1, INK, ' opacity="0.45"')}
    <ellipse cx="612" cy="271" rx="3.6" ry="2.6" fill="#fff6ea" opacity="0.9" transform="rotate(-15 612 271)"/>${strand(599, 254, 599.5, 261, 602.5, 267, 0.8, '#fff6ea', ' opacity="0.6"')}
    <!-- walrus moustache, drawn over the nose's underside so the bulb grows into the hair: two strand groups parting under the nose; the near one larger (3/4 turn), tips taper down past the mouth corners -->
    ${p('M606 293 C 598 286 584 286 575 293 C 569 299 566 306 564 313 C 562 319 560 323 556 327 C 564 325 571 321 577 318 C 581 316 585 314 589 313 Q 594 311 598 313 Q 602 310 606 312 Q 610 310 614 312 Q 619 310 623 313 C 627 315 630 319 633 324 C 635 319 636 315 637 312 C 640 309 641 304 638 299 C 634 291 622 287 614 289 C 611 290 608 291 606 293 Z', '#faf7f1', 2.6)}
    ${sh('M567 315 Q 578 307 596 308 Q 604 309 606 312 Q 602 310 598 313 Q 594 311 589 313 C 585 314 581 316 577 318 C 571 321 564 325 556 327 C 561 323 564 319 567 315 Z', C.beardSh, ' opacity="0.45"')}
    ${sh('M612 305 Q 626 303 636 310 L 637 312 C 636 315 635 319 633 324 C 630 319 627 315 623 313 Q 619 310 614 312 Z', C.beardSh, ' opacity="0.8"')}
    ${strand(604, 298, 591, 294, 577, 301, 1.3)}${strand(602, 304, 587, 301, 568, 316, 1.5)}${strand(598, 309, 584, 310, 562, 324, 1.1)}
    ${strand(609, 298, 621, 295, 632, 302, 1.2)}${strand(611, 304, 623, 303, 631, 315, 1.2, '#aea597')}
    ${strand(579, 295, 590, 289, 601, 293, 1.5, '#fffaf2', ' opacity="0.9"')}${ln('M606 297 L 606 302', 1.1, C.beardSh)}
  </g>`;
}

// ------------------------------------------------------------------ book + far hand (one unit)
export function bookAndHands(): string {
  const C = PAL;
  return `<g id="book">
    <!-- far hand: the book rests in its palm at the far bottom corner (palm behind/below the cover) -->
    ${merged(['M686 453 C 693 446 710 446 719 451 C 728 456 729 466 722 471 C 711 476 695 476 688 471 C 681 466 681 458 686 453 Z'], C.skin, 1.8)}
    ${sh('M688 467 C 697 472 712 473 721 469 C 724 466 725 463 724 461 C 720 467 705 470 690 465 Z', C.skinSh, ' opacity="0.55"')}
    ${ln('M692 468 Q 704 471 716 467', 1.2, C.skinSh, ' opacity="0.7"')}
    <!-- far cuff drawn over the palm's wrist end, so the sleeve covers the wrist like the near side -->
    <!-- the cuff shades the wrist, then flares a little over it; its rim over the palm thins to a soft edge -->
    ${sh('M712 446 C 704 450 701 458 703 466 C 705 471 709 474 715 475 C 710 467 709.5 455 712 446 Z', C.skinSh, ' opacity="0.75"')}
    ${sh('M713 442 C 726 438 740 446 740 459 C 740 470 731 477 717 476 C 710 468 708 451 713 442 Z', C.cardiganSh)}
    ${ln('M715 446 C 712.5 454 713 465 718 472', 1.2, C.cardiganHi, ' opacity="0.7"')}
    ${ln('M723 443 C 719.5 452 719.5 465 724 475', 1.3, '#1f3a40', ' opacity="0.85"')}${ln('M728 443 C 725 452 725 466 729 475 M734 446 C 732 453 732 466 735 472', 1, '#1f3a40', ' opacity="0.7"')}
    ${ln('M718 443 C 725 440 733 442 737 447', 1.4, '#f4be72', ' opacity="0.3"')}
    ${sh('M731 441 C 737 445 740 452 740 459 C 740 469 733 476 723 477 C 731 471 734 464 734 457 C 734 451 733 446 731 441 Z', '#24434a', ' opacity="0.8"')}
    ${taper([713, 442, 726, 438, 740, 446, 740, 459], (t) => 1.3 + 1.7 * ramp(0.55, 0.95, t), C.cardiganSh)}${taper([713, 442, 726, 438, 740, 446, 740, 459], (t) => 3 * ramp(0.6, 1, t))}
    ${ln('M740 459 C 740 470 731 477 717 476', 3)}
    ${taper([717, 476, 710, 468, 708, 451, 713, 442], (t) => 3 - 1.9 * Math.sin(Math.PI * t))}
    <!-- book: open spread tilted toward the viewer; its cover casts a cel shadow on the lap -->
    ${sh('M538 470 L 688 454 L 690 459.5 L 544 475 Z', C.cardiganSh)}
    ${p('M534 456 L 704 440 L 708 452 L 538 470 Z', C.cover, 3)}
    ${p('M538 456 C 540 432 544 412 550 400 C 576 398 600 402 620 412 L 620 448 C 596 446 566 450 538 456 Z', C.page, 3)}
    ${p('M620 412 C 640 400 664 394 690 394 C 696 410 700 428 702 442 C 676 442 646 444 620 448 Z', C.pageSh, 3)}
    ${ln('M620 412 L 620 448', 2, '#b9a27c')}
    ${[414, 422, 430, 438].map((y, i) => ln(`M${556 + i} ${y} Q 584 ${y - 2} 610 ${y + 4}`, 1.2, '#b9a27c')).join('')}
    ${[408, 416, 424, 432].map((y) => ln(`M630 ${y + 4} Q 656 ${y - 2} 686 ${y}`, 1.2, '#a98f68')).join('')}
    <!-- its fingers curl up over the cover's front edge as three short tips (never a single extended digit:
         a lone finger across the page read as a rude gesture) -->
    ${merged([
      'M676 452 C 680 445 690 445 692 451 C 694 457 688 461 681 459 Z',
      'M688 451 C 692 443 703 443 705 450 C 707 457 700 461 693 459 Z',
      'M700 448 C 704 441 713 442 714 448 C 716 454 710 457 704 455 Z',
      'M685 434 C 688 429 697 428 703 431 C 709 434 713 440 713 446 L 705 448 C 703 444 700 441 696 440 C 690 440 684 439 685 434 Z',
    ], C.skin, 1.8)}
    ${ln('M689 431 Q 694 429.5 699 430.5', 1.5, '#fde6d0', ' opacity="0.9"')}${joint('M697 434 Q 701 436 704 440', 'M698 431.5 Q 702 433.5 705 437.5')}
    ${joint('M690 452 Q 692 456 690 459', 'M687 450 Q 689 454 688 457')}
    ${joint('M702 450 Q 704 454 702 457', 'M699 448 Q 701 452 700 455')}
  </g>`;
}

// ------------------------------------------------------------------ near arm + hand (in front)
/** near upper arm: its own part, tucked under the torso edge (pivot ≈ 492,370), so it can rotate for gestures */
export function nearUpperArm(): string {
  const C = PAL;
  return `<g id="upperarm-near">
    ${p('M512 360 C 500 348 482 348 470 358 C 458 370 452 392 446 414 C 442 430 436 442 436 452 C 438 466 452 472 464 468 C 470 450 478 430 486 410 C 494 394 504 382 512 376 Z', C.cardigan)}
    ${sh('M486 410 C 478 430 470 450 464 468 C 456 470 448 468 442 462 C 456 446 468 424 476 402 Z', C.cardiganSh)}
    ${sh('M468 362 C 460 374 455 390 451 406 C 460 390 470 376 482 366 Z', C.cardiganHi, ' opacity="0.75"')}
    ${ln('M486 352 C 472 354 462 366 455 384 C 452 394 449 404 446 414', 2.2, '#f4be72', ' opacity="0.55"')}
    <!-- the cap rounds into the seam (a lamp sheen just outside the chest's edge), the sleeve drapes from the armpit, and
         bunches above the inner elbow -->
    ${ln('M497 356 C 492 364 489 374 487 388', 1.8, '#f4be72', ' opacity="0.3"')}
    ${fold('M485 397 C 479 403 475 411 472 421', 'M488 400 C 482 406 478 414 475 424')}
    ${fold('M479 421 C 474 427 470 433 468 440', 'M482 424 C 477 430 473 436 471 442', 0.8)}
    ${ln('M462 430 C 456 434 452 438 450 442', 1.2, C.cardiganSh, ' opacity="0.7"')}
  </g>`;
}

export function nearArm(): string {
  const C = PAL;
  // top edge from the elbow to the cuff: its ink grows in only where the forearm leaves the upper arm's silhouette (inside
  // it the bend is a soft crease); the elbow point lies on the upper arm's back contour, so the outline turns one corner
  const top = [442, 441, 470, 436, 500, 439, 526, 441];
  return `<g id="arm-near">
    <!-- forearm: from the elbow on the chair arm forward to the book; the cuff flares a little over the wrist -->
    ${sh('M442 441 C 470 436 500 439 526 441 C 534 440 542 440 547 443 C 553 447 555 456 551 464 C 546 469 536 471 526 470 C 494 475 466 476 446 471 C 438 468 434 459 435 451 C 436 446 438 442 442 441 Z', C.cardigan)}
    ${sh('M452 471 C 482 472 512 469 540 466 C 545 465 549 464 551 463 C 546 469 536 471 526 470 C 494 475 466 476 452 473 Z', C.cardiganSh)}
    ${sh('M449 443 C 466 438 486 436 504 437 C 486 440 467 442 451 447 Z', '#f4be72', ' opacity="0.5"')}
    ${fold('M474 443 C 479 446 484 447 490 446', 'M475 440.5 C 480 443 485 444 491 443')}
    ${fold('M470 448 C 475 451 480 452 485 451', 'M471 446 C 476 449 481 450 486 449', 0.5)}
    ${ln('M452 450 Q 462 456 460 466 M444 456 Q 450 462 448 468', IN, C.cardiganSh)}
    ${ln('M527 441 C 532 450 532 461 527 470', 1.8, C.cardiganSh)}${ln('M535 441 C 539 450 539 461 535 470 M542 441 C 546 450 546 460 542 468', 1, C.cardiganSh, ' opacity="0.8"')}
    ${ln('M548 446 C 551 451 551.5 458 549 463', 1.2, C.cardiganHi, ' opacity="0.8"')}
    ${ln('M482 474 Q 496 467 512 473', IN, C.cardiganSh)}
    ${taper(top, () => 1.5, '#1f3a40', ' opacity="0.85"')}
    ${taper(top, (t) => 4 * ramp(0.2, 0.38, t))}
    ${ln('M526 441 C 534 440 542 440 547 443', OUT)}
    ${taper([547, 443, 553, 447, 555, 456, 551, 464], (t) => 4 - 2.2 * Math.sin(Math.PI * t))}
    ${ln('M551 464 C 546 469 536 471 526 470 C 494 475 466 476 446 471 C 438 468 434 459 435 451 C 435.4 447 436.4 444.4 438 442.6', OUT)}
  </g>`;
}

/** near hand gripping the book's near edge (rest drawing) */
export function nearGripHand(): string {
  const C = PAL;
  return `<g id="hand-near-grip">
    <!-- near hand: back of the hand under the book's near corner, two finger lobes curling up over the cover's
         front edge, a knuckle line, a short thumb on the page tipped toward the spine -->
    ${merged([
      'M540 458 C 548 450 562 450 570 455 C 581 461 586 470 581 477 C 570 483 552 483 543 477 C 536 471 535 463 540 458 Z',
      'M572 460 C 579 454 590 455 592 462 C 594 470 586 475 577 473 Z',
      'M586 459 C 592 453 602 454 604 461 C 606 468 598 472 590 470 Z',
      'M557 451 C 562 445 571 441 578 442 C 584 443 585 449 580 452 C 575 454 570 456 566 458 C 560 460 557 456 557 451 Z',
    ], C.skin, 2.4)}
    ${sh('M550 446 C 556 449 559 456 558 463 C 557 470 551 474 543 475 L 541 468 C 548 467 552 464 553 458 C 553 453 552 449 550 446 Z', C.skinSh, ' opacity="0.55"')}
    ${joint('M582 464 Q 585 469 583 473', 'M578 462 Q 581 466 580 470')}
    ${joint('M596 461 Q 599 465 597 469', 'M592 459 Q 595 463 594 467')}
    ${ln('M565 446 Q 571 443 577 443', 1.8, '#fde6d0', ' opacity="0.95"')}
    ${joint('M562 456 Q 568 452 574 452', 'M562 452 Q 568 449 574 449')}
    ${ln('M550 466 Q 562 470 574 468', 1.2, C.skinSh, ' opacity="0.7"')}
    ${ln('M577 443 Q 581 444 580 447', 1.1, C.skinSh)}
  </g>`;
}

/**
 * Near hand open, palm toward the listener, for gestures. Drawn around the wrist (552,458) in the forearm's
 * frame; fingers point 30° above the forearm, so with the forearm raised ~60° they point up.
 * Built with the ink-underlay trick: every shape is stroked thick in ink first, then filled on top, so the
 * palm, fingers and thumb merge into one silhouette with one outline.
 */
export function nearOpenHand(): string {
  const C = PAL;
  const w = { x: 552, y: 458 };
  const parts: [number, number, number, number, number][] = [
    // [x0, y0, x1, y1, width] in hand-local units (+x along the fingers)
    [-2, 0, 8, 0, 18], // wrist into the palm
    [10, -4, 25, -13, 9], [11, -1, 30, -3, 9], [10, 3, 28, 6, 8.5], [8, 7, 21, 14, 7.5], // fingers, tips splayed so each notch shows
    [2, -8, 10, -19, 9.5], // thumb, a clear gap from the index finger; shorter than the fingers
  ];
  const seg = (q: [number, number, number, number, number], extra: number, color: string) =>
    `<line x1="${q[0]}" y1="${q[1]}" x2="${q[2]}" y2="${q[3]}" stroke="${color}" stroke-width="${q[4] + extra}" stroke-linecap="round"/>`;
  const palm = (extra: number, color: string) => `<ellipse cx="9" cy="1" rx="${11 + extra / 2}" ry="${10 + extra / 2}" fill="${color}"/>`;
  return `<g id="hand-near-open" transform="translate(${w.x} ${w.y}) rotate(-30) scale(1.35)">
    ${palm(2.7, INK)}${parts.map((q) => seg(q, 2.7, INK)).join('')}
    ${palm(0, C.skin)}${parts.map((q) => seg(q, 0, C.skin)).join('')}
    <ellipse cx="1.5" cy="0.5" rx="4" ry="8.5" fill="${C.skinSh}" opacity="0.5"/>
    ${ln('M14 -4 Q 19 -6 23 -9 M15 1 Q 21 1 26 2 M13 6 Q 18 8 22 10', 0.9, C.skinSh)}
    ${ln('M4 -3 Q 9 1 6 7', 0.9, C.skinSh)}
    ${joint('M17 -11 Q 18.8 -9.4 19.6 -6.9', 'M15.6 -10.3 Q 17.4 -8.6 18.2 -6.1')}
    ${joint('M21.2 -4.6 Q 22.2 -2.1 21.8 0.4', 'M19.6 -4.4 Q 20.6 -1.9 20.2 0.6')}
    ${joint('M20.3 2.2 Q 20.9 4.7 19.5 7.1', 'M18.7 1.9 Q 19.3 4.4 17.9 6.8')}
    ${joint('M16.2 9 Q 15.9 11.2 14.2 12.8', 'M14.8 8.2 Q 14.5 10.4 12.8 12')}
    ${joint('M4.7 -16.6 Q 7.4 -15.4 9.3 -13.4', 'M3.8 -15.3 Q 6.4 -13.6 8.4 -12.1')}
  </g>`;
}

/** rig pose: everything 0 = the key art exactly */
export interface RigPose {
  /** head tilt (deg, + = clockwise = nodding forward toward the facing side) and drop (px) */
  head: number;
  headDy: number;
  /** 0..1 breath (chest rises ~2 px, torso stretches 1%) */
  breath: number;
  /** near upper arm about the shoulder, near forearm about the elbow (deg, - = raising) */
  upper: number;
  fore: number;
  /** swap the near grip hand for the open gesture hand */
  open: boolean;
  /** whole upper body (torso, head, arms, book) about the hips (deg, + = leaning forward toward the facing side) */
  lean?: number;
  /** spine bend (deg at the neck, + = curling forward, - = arching back): the torso drawing is warped so the bend grows
   *  from 0 at the hips (planted on the thighs) to full at the neck; head, arms and book ride on their attachment points */
  spine?: number;
}
export const RIG_REST: RigPose = { head: 0, headDy: 0, breath: 0, upper: 0, fore: 0, open: false, lean: 0, spine: 0 };

// pivots in the character's frame
const PIV = { neck: [582, 338], shoulder: [492, 370], elbow: [446, 456], hips: [586, 486], grip: [704, 455] } as const;

/** spine bend: a point's rotation about the hips, in proportion to its height between the hips and the neck */
const spineAngle = (y: number, bend: number) => bend * Math.min(1.15, Math.max(0, (PIV.hips[1] - y) / (PIV.hips[1] - PIV.neck[1])));
/** warp an SVG fragment's absolute coordinates (path M/L/C/Q/S/T/Z and circle centres) through the spine bend */
function bendSvg(svg: string, bend: number): string {
  const [hx, hy] = PIV.hips;
  const warp = (x: number, y: number) => {
    const a = (spineAngle(y, bend) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return [hx + (x - hx) * c - (y - hy) * s, hy + (x - hx) * s + (y - hy) * c].map((v) => +v.toFixed(2));
  };
  return svg
    .replace(/ d="([^"]*)"/g, (_, d: string) => {
      if (/[a-zHVA]/.test(d.replace(/[eE]-?\d/g, ''))) throw new Error(`bendSvg: only absolute M/L/C/Q/S/T/Z paths: ${d.slice(0, 40)}`);
      return ` d="${d.replace(/(-?\d*\.?\d+)[ ,]+(-?\d*\.?\d+)/g, (_m, x: string, y: string) => warp(+x, +y).join(' '))}"`;
    })
    .replace(/cx="(-?[\d.]+)" cy="(-?[\d.]+)"/g, (_, x: string, y: string) => { const [a, b] = warp(+x, +y); return `cx="${a}" cy="${b}"`; });
}

/** the key art driven by a rig pose (cutout animation of the authored parts) */
export function keyArtRig(s: KeyState = REST, r: RigPose = RIG_REST): string {
  const lift = -2.2 * r.breath;
  const g = (t: string, body: string) => (t ? `<g transform="${t}">${body}</g>` : body);
  const torsoT = r.breath ? `translate(${PIV.hips[0]} ${PIV.hips[1]}) scale(1 ${(1 + 0.01 * r.breath).toFixed(4)}) translate(${-PIV.hips[0]} ${-PIV.hips[1]})` : '';
  const up = lift ? `translate(0 ${lift.toFixed(2)})` : '';
  const headT = [up, r.headDy ? `translate(0 ${r.headDy.toFixed(2)})` : '', r.head ? `rotate(${r.head.toFixed(2)} ${PIV.neck[0]} ${PIV.neck[1]})` : ''].filter(Boolean).join(' ');
  const upperT = [up, r.upper ? `rotate(${r.upper.toFixed(2)} ${PIV.shoulder[0]} ${PIV.shoulder[1]})` : ''].filter(Boolean).join(' ');
  const foreT = r.fore ? `rotate(${r.fore.toFixed(2)} ${PIV.elbow[0]} ${PIV.elbow[1]})` : '';
  const hand = r.open ? nearOpenHand() : nearGripHand();
  const leanT = r.lean ? `rotate(${r.lean.toFixed(2)} ${PIV.hips[0]} ${PIV.hips[1]})` : '';
  // spine: the torso is warped; everything attached rides rigidly with its attachment point (shoulders carry the arms
  // and the book they hold, the neck carries the head)
  const bend = r.spine ?? 0;
  const ride = (y: number) => (bend ? `rotate(${spineAngle(y, bend).toFixed(3)} ${PIV.hips[0]} ${PIV.hips[1]})` : '');
  const shoulders = ride(PIV.shoulder[1]), neck = ride(PIV.neck[1]);
  // the book settles when the near hand lets go: its near end dips onto the lap, pivoting about the far grip (the far
  // hand rides with it), in proportion to how far the gesture has gone; 0 at rest
  const dip = r.open ? Math.min(1, Math.max(0, -r.fore / 35)) : 0;
  const bookT = dip ? `rotate(${(-3.5 * dip).toFixed(2)} ${PIV.grip[0]} ${PIV.grip[1]})` : '';
  return `<g transform="translate(0 -12)">` + chairBack() + `<g id="character" transform="translate(${CHAR_DX} 0)">` +
    legs() + g(leanT, g(shoulders, g(up, farArm()) + g(upperT, nearUpperArm())) + g(torsoT, bend ? bendSvg(torso(), bend) : torso()) + g(neck, g(headT, head(s))) +
    g(shoulders, g(up, g(bookT, bookAndHands())) + g(upperT, g(foreT, hand + nearArm())))) + `</g></g>`;
}

/** the whole key pose, back to front */
export function keyArt(s: KeyState = REST): string {
  return `<g transform="translate(0 -12)">` + chairBack() + `<g id="character" transform="translate(${CHAR_DX} 0)">` + legs() + farArm() + nearUpperArm() + torso() + head(s) + bookAndHands() + nearGripHand() + nearArm() + `</g></g>`;
}
