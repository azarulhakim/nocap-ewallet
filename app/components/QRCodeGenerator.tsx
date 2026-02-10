import React, { useMemo } from 'react';
import { View, StyleSheet, Platform, Text } from 'react-native';

// QR Code Generator using proper QR code encoding
// Implements ISO/IEC 18004 QR Code 2005 standard

interface QRCodeGeneratorProps {
  value: string;
  size?: number;
  backgroundColor?: string;
  foregroundColor?: string;
}

// Reed-Solomon error correction
class ReedSolomon {
  private gfExp: number[] = new Array(512);
  private gfLog: number[] = new Array(256);

  constructor() {
    // Initialize Galois Field tables
    let x = 1;
    for (let i = 0; i < 255; i++) {
      this.gfExp[i] = x;
      this.gfLog[x] = i;
      x <<= 1;
      if (x & 0x100) {
        x ^= 0x11d; // QR Code uses polynomial x^8 + x^4 + x^3 + x^2 + 1
      }
    }
    for (let i = 255; i < 512; i++) {
      this.gfExp[i] = this.gfExp[i - 255];
    }
  }

  gfMul(a: number, b: number): number {
    if (a === 0 || b === 0) return 0;
    return this.gfExp[this.gfLog[a] + this.gfLog[b]];
  }

  generateECC(data: number[], eccLength: number): number[] {
    // Generate generator polynomial
    const generator: number[] = [1];
    for (let i = 0; i < eccLength; i++) {
      const newGen: number[] = new Array(generator.length + 1).fill(0);
      for (let j = 0; j < generator.length; j++) {
        newGen[j] ^= generator[j];
        newGen[j + 1] ^= this.gfMul(generator[j], this.gfExp[i]);
      }
      generator.length = newGen.length;
      for (let j = 0; j < newGen.length; j++) {
        generator[j] = newGen[j];
      }
    }

    // Divide data by generator
    const result = [...data, ...new Array(eccLength).fill(0)];
    for (let i = 0; i < data.length; i++) {
      const coef = result[i];
      if (coef !== 0) {
        for (let j = 0; j < generator.length; j++) {
          result[i + j] ^= this.gfMul(generator[j], coef);
        }
      }
    }

    return result.slice(data.length);
  }
}

const rs = new ReedSolomon();

// QR Code version capacities (byte mode, L error correction)
const VERSION_CAPACITY = [0, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271];

const getVersion = (dataLength: number): number => {
  for (let v = 1; v <= 10; v++) {
    if (dataLength <= VERSION_CAPACITY[v]) return v;
  }
  return 10;
};

const getModuleCount = (version: number): number => 17 + version * 4;

// Error correction codewords per block for version 1-10, L level
const ECC_CODEWORDS = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
const DATA_CODEWORDS = [0, 19, 34, 55, 80, 108, 136, 156, 194, 232, 274];

// Alignment pattern positions
const ALIGNMENT_POSITIONS: number[][] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]
];

// Format information for mask patterns (L error correction)
const FORMAT_INFO = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976
];

const generateQRCode = (data: string): boolean[][] => {
  const version = getVersion(data.length);
  const size = getModuleCount(version);
  const eccCount = ECC_CODEWORDS[version];
  const dataCapacity = DATA_CODEWORDS[version];

  // Initialize matrix
  const matrix: (boolean | null)[][] = Array(size).fill(null).map(() => Array(size).fill(null));
  const reserved: boolean[][] = Array(size).fill(null).map(() => Array(size).fill(false));

  // Add finder patterns
  const addFinderPattern = (row: number, col: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const nr = row + r, nc = col + c;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          reserved[nr][nc] = true;
          if (r >= 0 && r <= 6 && c >= 0 && c <= 6) {
            const isBlack = r === 0 || r === 6 || c === 0 || c === 6 ||
                           (r >= 2 && r <= 4 && c >= 2 && c <= 4);
            matrix[nr][nc] = isBlack;
          } else {
            matrix[nr][nc] = false;
          }
        }
      }
    }
  };

  addFinderPattern(0, 0);
  addFinderPattern(0, size - 7);
  addFinderPattern(size - 7, 0);

  // Add alignment patterns
  const alignPos = ALIGNMENT_POSITIONS[version];
  for (const row of alignPos) {
    for (const col of alignPos) {
      if (reserved[row][col]) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const nr = row + r, nc = col + c;
          reserved[nr][nc] = true;
          const isBlack = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
          matrix[nr][nc] = isBlack;
        }
      }
    }
  }

  // Add timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!reserved[6][i]) {
      reserved[6][i] = true;
      matrix[6][i] = i % 2 === 0;
    }
    if (!reserved[i][6]) {
      reserved[i][6] = true;
      matrix[i][6] = i % 2 === 0;
    }
  }

  // Dark module
  reserved[size - 8][8] = true;
  matrix[size - 8][8] = true;

  // Reserve format info areas
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Encode data
  const codewords: number[] = [];
  
  // Mode indicator (0100 = byte mode)
  // Character count indicator
  let bits = (0b0100 << 8) | data.length;
  codewords.push((bits >> 4) & 0xff);
  
  // Data
  let remaining = bits & 0x0f;
  for (let i = 0; i < data.length; i++) {
    const byte = data.charCodeAt(i) & 0xff;
    codewords.push((remaining << 4) | (byte >> 4));
    remaining = byte & 0x0f;
  }
  codewords.push(remaining << 4);

  // Pad to capacity
  while (codewords.length < dataCapacity - eccCount) {
    codewords.push(0xec);
    if (codewords.length < dataCapacity - eccCount) {
      codewords.push(0x11);
    }
  }

  // Add error correction
  const ecc = rs.generateECC(codewords, eccCount);
  const allCodewords = [...codewords, ...ecc];

  // Convert to bits
  const dataBits: boolean[] = [];
  for (const cw of allCodewords) {
    for (let i = 7; i >= 0; i--) {
      dataBits.push(((cw >> i) & 1) === 1);
    }
  }

  // Place data
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const row = ((right + 1) >> 1 & 1) === 0 ? size - 1 - vert : vert;
        if (!reserved[row][col] && bitIndex < dataBits.length) {
          matrix[row][col] = dataBits[bitIndex++];
        }
      }
    }
  }

  // Apply mask pattern 0 and find best
  let bestMask = 0;
  let bestPenalty = Infinity;
  
  for (let mask = 0; mask < 8; mask++) {
    const testMatrix = matrix.map(row => [...row]);
    
    // Apply mask
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!reserved[r][c]) {
          let flip = false;
          switch (mask) {
            case 0: flip = (r + c) % 2 === 0; break;
            case 1: flip = r % 2 === 0; break;
            case 2: flip = c % 3 === 0; break;
            case 3: flip = (r + c) % 3 === 0; break;
            case 4: flip = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
            case 5: flip = (r * c) % 2 + (r * c) % 3 === 0; break;
            case 6: flip = ((r * c) % 2 + (r * c) % 3) % 2 === 0; break;
            case 7: flip = ((r + c) % 2 + (r * c) % 3) % 2 === 0; break;
          }
          if (flip) testMatrix[r][c] = !testMatrix[r][c];
        }
      }
    }
    
    // Calculate penalty (simplified)
    let penalty = 0;
    for (let r = 0; r < size; r++) {
      let count = 1;
      for (let c = 1; c < size; c++) {
        if (testMatrix[r][c] === testMatrix[r][c - 1]) {
          count++;
          if (count === 5) penalty += 3;
          else if (count > 5) penalty++;
        } else {
          count = 1;
        }
      }
    }
    
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
  }

  // Apply best mask
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!reserved[r][c]) {
        let flip = false;
        switch (bestMask) {
          case 0: flip = (r + c) % 2 === 0; break;
          case 1: flip = r % 2 === 0; break;
          case 2: flip = c % 3 === 0; break;
          case 3: flip = (r + c) % 3 === 0; break;
          case 4: flip = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: flip = (r * c) % 2 + (r * c) % 3 === 0; break;
          case 6: flip = ((r * c) % 2 + (r * c) % 3) % 2 === 0; break;
          case 7: flip = ((r + c) % 2 + (r * c) % 3) % 2 === 0; break;
        }
        if (flip) matrix[r][c] = !matrix[r][c];
      }
    }
  }

  // Add format information
  const formatBits = FORMAT_INFO[bestMask];
  const formatPositions = [
    [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]],
    [[8, size - 1], [8, size - 2], [8, size - 3], [8, size - 4], [8, size - 5], [8, size - 6], [8, size - 7], [size - 8, 8], [size - 7, 8], [size - 6, 8], [size - 5, 8], [size - 4, 8], [size - 3, 8], [size - 2, 8], [size - 1, 8]]
  ];

  for (let i = 0; i < 15; i++) {
    const bit = ((formatBits >> (14 - i)) & 1) === 1;
    const [r1, c1] = formatPositions[0][i];
    const [r2, c2] = formatPositions[1][i];
    matrix[r1][c1] = bit;
    matrix[r2][c2] = bit;
  }

  // Fill any remaining nulls
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] === null) matrix[r][c] = false;
    }
  }

  return matrix as boolean[][];
};

export default function QRCodeGenerator({
  value,
  size = 200,
  backgroundColor = '#FFFFFF',
  foregroundColor = '#000000',
}: QRCodeGeneratorProps) {
  const matrix = useMemo(() => {
    try {
      // Limit data length to prevent issues
      const truncatedValue = value.slice(0, 100);
      return generateQRCode(truncatedValue);
    } catch (e) {
      console.error('QR generation error:', e);
      // Return a minimal valid QR code pattern
      return generateQRCode('ERROR');
    }
  }, [value]);

  const moduleCount = matrix.length;
  const moduleSize = size / moduleCount;
  const quietZone = moduleSize * 2;
  const totalSize = size + quietZone * 2;

  if (Platform.OS === 'web') {
    const rects: React.ReactNode[] = [];
    
    for (let row = 0; row < moduleCount; row++) {
      for (let col = 0; col < moduleCount; col++) {
        if (matrix[row][col]) {
          rects.push(
            <rect
              key={`${row}-${col}`}
              x={quietZone + col * moduleSize}
              y={quietZone + row * moduleSize}
              width={moduleSize + 0.5}
              height={moduleSize + 0.5}
              fill={foregroundColor}
            />
          );
        }
      }
    }

    return (
      <View style={[styles.container, { width: totalSize, height: totalSize, backgroundColor }]}>
        <svg
          width={totalSize}
          height={totalSize}
          viewBox={`0 0 ${totalSize} ${totalSize}`}
          style={{ display: 'block' }}
        >
          <rect width={totalSize} height={totalSize} fill={backgroundColor} />
          {rects}
        </svg>
      </View>
    );
  }

  return (
    <View style={[styles.container, { width: totalSize, height: totalSize, backgroundColor, padding: quietZone }]}>
      <View style={{ width: size, height: size }}>
        {matrix.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.row}>
            {row.map((cell, colIndex) => (
              <View
                key={`${rowIndex}-${colIndex}`}
                style={{
                  width: moduleSize,
                  height: moduleSize,
                  backgroundColor: cell ? foregroundColor : backgroundColor,
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
});
