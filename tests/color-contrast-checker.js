"use strict";

/**
 * Color Contrast Checker based on bbc/color-contrast-checker (WCAG 2.0 & WCAG 2.1)
 * https://github.com/bbc/color-contrast-checker
 */

function ColorContrastChecker() {}

ColorContrastChecker.prototype = {
  fontSize: 14,
  rgbClass: {
    toString: function() {
      return "<r: " + this.r + " g: " + this.g + " b: " + this.b + " >";
    }
  },
  isValidSixDigitColorCode: function(hex) {
    var regSixDigitColorcode = /^(#)?([0-9a-fA-F]{6})$/;
    return regSixDigitColorcode.test(hex);
  },
  isValidThreeDigitColorCode: function(hex) {
    var regThreeDigitColorcode = /^(#)?([0-9a-fA-F]{3})$/;
    return regThreeDigitColorcode.test(hex);
  },
  isValidColorCode: function(hex) {
    return this.isValidSixDigitColorCode(hex) || this.isValidThreeDigitColorCode(hex);
  },
  convertColorToSixDigit: function(hex) {
    var h = hex.startsWith('#') ? hex.slice(1) : hex;
    return "#" + h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  },
  hexToLuminance: function(color) {
    var hex = color.startsWith('#') ? color : '#' + color;
    if (this.isValidThreeDigitColorCode(hex)) {
      hex = this.convertColorToSixDigit(hex);
    }
    if (!this.isValidSixDigitColorCode(hex)) {
      throw new Error("Invalid Color: " + color);
    }

    var rgb = this.getRGBFromHex(hex);
    var LRGB = this.calculateLRGB(rgb);
    return this.calculateLuminance(LRGB);
  },
  rgbToLuminance: function(r, g, b) {
    var LRGB = this.calculateLRGB({ r, g, b });
    return this.calculateLuminance(LRGB);
  },
  calculateLuminance: function(lRGB) {
    return 0.2126 * lRGB.r + 0.7152 * lRGB.g + 0.0722 * lRGB.b;
  },
  getRGBFromHex: function(color) {
    var hex = color.startsWith('#') ? color.slice(1) : color;
    var rVal = parseInt(hex.slice(0, 2), 16);
    var gVal = parseInt(hex.slice(2, 4), 16);
    var bVal = parseInt(hex.slice(4, 6), 16);
    return { r: rVal, g: gVal, b: bVal };
  },
  calculateSRGB: function(rgb) {
    return {
      r: rgb.r / 255,
      g: rgb.g / 255,
      b: rgb.b / 255
    };
  },
  calculateLRGB: function(rgb) {
    var sRGB = this.calculateSRGB(rgb);
    var lRGB = {};
    for (var key in sRGB) {
      var val = sRGB[key];
      if (val <= 0.03928) {
        lRGB[key] = val / 12.92;
      } else {
        lRGB[key] = Math.pow((val + 0.055) / 1.055, 2.4);
      }
    }
    return lRGB;
  },
  getContrastRatio: function(lumA, lumB) {
    var lighter = Math.max(lumA, lumB);
    var darker = Math.min(lumA, lumB);
    return (lighter + 0.05) / (darker + 0.05);
  },
  check: function(colorA, colorB, fontSize = 14, isBold = false) {
    var lumA = typeof colorA === 'string' ? this.hexToLuminance(colorA) : this.rgbToLuminance(colorA.r, colorA.g, colorA.b);
    var lumB = typeof colorB === 'string' ? this.hexToLuminance(colorB) : this.rgbToLuminance(colorB.r, colorB.g, colorB.b);
    var ratio = this.getContrastRatio(lumA, lumB);

    // WCAG requirements:
    // Large text is at least 18pt (24px) or 14pt (18.66px) bold
    var isLarge = fontSize >= 24 || (fontSize >= 18.66 && isBold);
    var reqAA = isLarge ? 3.0 : 4.5;
    var reqAAA = isLarge ? 4.5 : 7.0;

    return {
      ratio: Math.round(ratio * 100) / 100,
      isLargeText: isLarge,
      WCAG_AA: ratio >= reqAA,
      WCAG_AAA: ratio >= reqAAA,
      minRequiredAA: reqAA,
      minRequiredAAA: reqAAA
    };
  }
};

module.exports = ColorContrastChecker;
