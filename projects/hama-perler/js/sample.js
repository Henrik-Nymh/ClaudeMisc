// Built-in example picture (a toadstool in the grass), drawn with canvas shapes so the tool
// opens with something to look at.
(function (H) {
  'use strict';

  function sampleImage() {
    const S = 400;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const g = cv.getContext('2d');

    g.fillStyle = '#5db3e6';
    g.fillRect(0, 0, S, S);
    // sun
    g.fillStyle = '#f2c500';
    g.beginPath(); g.arc(330, 70, 36, 0, Math.PI * 2); g.fill();
    // cloud
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[70, 80, 26], [100, 66, 32], [134, 82, 24], [100, 92, 22]]) {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // grass hill
    g.fillStyle = '#4caf3d';
    g.beginPath(); g.ellipse(200, 430, 330, 120, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2f8a2c';
    g.beginPath(); g.ellipse(200, 450, 330, 100, 0, 0, Math.PI * 2); g.fill();

    // stem
    g.fillStyle = '#f6e3c6';
    g.beginPath(); g.roundRect(150, 190, 100, 140, [20, 20, 36, 36]); g.fill();
    g.fillStyle = '#e2c29a';
    g.beginPath(); g.roundRect(222, 196, 28, 130, [0, 20, 36, 0]); g.fill();
    // face
    g.fillStyle = '#1b1b24';
    g.beginPath(); g.ellipse(182, 250, 8, 14, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(218, 250, 8, 14, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(184, 244, 3.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(220, 244, 3.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f59aa8';
    g.beginPath(); g.ellipse(166, 272, 10, 6, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(234, 272, 10, 6, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1b1b24'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.arc(200, 270, 12, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke();

    // cap
    g.fillStyle = '#d9262e';
    g.beginPath();
    g.moveTo(70, 205);
    g.bezierCurveTo(70, 60, 330, 60, 330, 205);
    g.quadraticCurveTo(200, 232, 70, 205);
    g.fill();
    g.fillStyle = '#a3141c';
    g.beginPath();
    g.moveTo(70, 205);
    g.quadraticCurveTo(200, 232, 330, 205);
    g.quadraticCurveTo(200, 214, 70, 205);
    g.fill();
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[200, 110, 22], [130, 150, 18], [270, 150, 18], [168, 186, 11], [236, 186, 11], [110, 196, 8], [292, 196, 8]]) {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // flowers
    for (const [x, y, c] of [[70, 330, '#ffd23a'], [320, 340, '#f59aa8'], [118, 362, '#ffffff']]) {
      g.fillStyle = c;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        g.beginPath(); g.arc(x + Math.cos(a) * 9, y + Math.sin(a) * 9, 7, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#f07a1a';
      g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    }
    return cv;
  }

  H.sampleImage = sampleImage;
})(globalThis.Hama = globalThis.Hama || {});
