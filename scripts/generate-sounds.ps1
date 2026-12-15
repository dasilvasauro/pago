# Generates 4 crisp 44.1kHz 16-bit mono PCM WAV notification sounds for Pago Android
$ErrorActionPreference = 'Stop'
$rawDir = Join-Path $PSScriptRoot '..\android\app\src\main\res\raw'
New-Item -ItemType Directory -Force $rawDir | Out-Null

$sr = 44100
$pi2 = [Math]::PI * 2.0

function Write-Wav([string]$path, [double[]]$samples) {
    $maxAbs = 0.0
    for ($i = 0; $i -lt $samples.Length; $i++) {
        $a = [Math]::Abs($samples[$i])
        if ($a -gt $maxAbs) { $maxAbs = $a }
    }
    $scale = if ($maxAbs -gt 0.0001) { 0.88 / $maxAbs } else { 1.0 }

    $dataSize = $samples.Length * 2
    $fs = [System.IO.File]::Create($path)
    $bw = New-Object System.IO.BinaryWriter($fs)
    try {
        $bw.Write([System.Text.Encoding]::ASCII.GetBytes('RIFF'))
        $bw.Write([int](36 + $dataSize))
        $bw.Write([System.Text.Encoding]::ASCII.GetBytes('WAVE'))
        $bw.Write([System.Text.Encoding]::ASCII.GetBytes('fmt '))
        $bw.Write([int]16)
        $bw.Write([Int16]1)        # PCM
        $bw.Write([Int16]1)        # Mono
        $bw.Write([int]$sr)        # Sample rate
        $bw.Write([int]($sr * 2))  # Byte rate
        $bw.Write([Int16]2)        # Block align
        $bw.Write([Int16]16)       # Bits per sample
        $bw.Write([System.Text.Encoding]::ASCII.GetBytes('data'))
        $bw.Write([int]$dataSize)

        for ($i = 0; $i -lt $samples.Length; $i++) {
            $v = $samples[$i] * $scale
            if ($v -gt 1.0) { $v = 1.0 }
            if ($v -lt -1.0) { $v = -1.0 }
            $bw.Write([Int16]([Math]::Round($v * 32767.0)))
        }
    } finally {
        $bw.Close()
        $fs.Close()
    }
}

$rng = New-Object System.Random 42

# 1. Caixa Registradora ("Cha-ching!")
$len1 = [int]($sr * 0.80)
$s1 = New-Object double[] $len1
for ($i = 0; $i -lt $len1; $i++) {
    $t = $i / $sr
    $v = 0.0
    # Crisp mechanical drawer slide / click (0.00s - 0.12s)
    if ($t -lt 0.13) {
        $envC = [Math]::Sin([Math]::PI * ($t / 0.13)) * [Math]::Exp(-$t * 16.0)
        $noise = ($rng.NextDouble() * 2.0 - 1.0)
        $v += $envC * (0.28 * $noise + 0.25 * [Math]::Sin($pi2 * 1450.0 * $t) + 0.18 * [Math]::Sin($pi2 * 2920.0 * $t))
    }
    # Bright register bell ring starting at 0.11s
    if ($t -ge 0.11) {
        $tb = $t - 0.11
        $atk = [Math]::Min(1.0, $tb / 0.003)
        $v += $atk * (
            0.55 * [Math]::Sin($pi2 * 2093.0 * $tb) * [Math]::Exp(-$tb * 5.2) +
            0.35 * [Math]::Sin($pi2 * 4186.0 * $tb) * [Math]::Exp(-$tb * 7.5) +
            0.22 * [Math]::Sin($pi2 * 5620.0 * $tb) * [Math]::Exp(-$tb * 10.5) +
            0.14 * [Math]::Sin($pi2 * 3136.0 * $tb) * [Math]::Exp(-$tb * 6.4)
        )
    }
    $s1[$i] = $v
}
Write-Wav (Join-Path $rawDir 'pago_cash_register.wav') $s1

# 2. Moedas (Three metallic cascading coin clinks)
$len2 = [int]($sr * 0.65)
$s2 = New-Object double[] $len2
$hits = @(
    @{ start = 0.00; f1 = 2637.0; f2 = 5274.0; f3 = 6980.0; amp = 0.72 },
    @{ start = 0.10; f1 = 3136.0; f2 = 6272.0; f3 = 8240.0; amp = 0.85 },
    @{ start = 0.21; f1 = 3951.0; f2 = 7902.0; f3 = 9950.0; amp = 1.00 }
)
for ($i = 0; $i -lt $len2; $i++) {
    $t = $i / $sr
    $v = 0.0
    foreach ($h in $hits) {
        if ($t -ge $h.start) {
            $dt = $t - $h.start
            $atk = [Math]::Min(1.0, $dt / 0.002)
            $v += $h.amp * $atk * (
                0.58 * [Math]::Sin($pi2 * $h.f1 * $dt) * [Math]::Exp(-$dt * 9.5) +
                0.28 * [Math]::Sin($pi2 * $h.f2 * $dt) * [Math]::Exp(-$dt * 14.0) +
                0.15 * [Math]::Sin($pi2 * $h.f3 * $dt) * [Math]::Exp(-$dt * 20.0)
            )
        }
    }
    $s2[$i] = $v
}
Write-Wav (Join-Path $rawDir 'pago_coins.wav') $s2

# 3. Sino Nítido (Clear double-strike bell E6 -> B6)
$len3 = [int]($sr * 0.85)
$s3 = New-Object double[] $len3
$notes3 = @(
    @{ start = 0.00; f = 1318.51; amp = 0.85 },
    @{ start = 0.18; f = 1975.53; amp = 1.00 }
)
for ($i = 0; $i -lt $len3; $i++) {
    $t = $i / $sr
    $v = 0.0
    foreach ($n in $notes3) {
        if ($t -ge $n.start) {
            $dt = $t - $n.start
            $atk = [Math]::Min(1.0, $dt / 0.004)
            $v += $n.amp * $atk * (
                0.65 * [Math]::Sin($pi2 * $n.f * $dt) * [Math]::Exp(-$dt * 5.0) +
                0.25 * [Math]::Sin($pi2 * ($n.f * 2.0) * $dt) * [Math]::Exp(-$dt * 8.5) +
                0.12 * [Math]::Sin($pi2 * ($n.f * 2.98) * $dt) * [Math]::Exp(-$dt * 12.0)
            )
        }
    }
    $s3[$i] = $v
}
Write-Wav (Join-Path $rawDir 'pago_clear_bell.wav') $s3

# 4. Toque Limpo (Clean modern two-tone chime C6 -> G6)
$len4 = [int]($sr * 0.55)
$s4 = New-Object double[] $len4
$notes4 = @(
    @{ start = 0.00; f = 1046.50; amp = 0.82 },
    @{ start = 0.14; f = 1567.98; amp = 1.00 }
)
for ($i = 0; $i -lt $len4; $i++) {
    $t = $i / $sr
    $v = 0.0
    foreach ($n in $notes4) {
        if ($t -ge $n.start) {
            $dt = $t - $n.start
            $atk = [Math]::Min(1.0, $dt / 0.008)
            $v += $n.amp * $atk * (
                0.78 * [Math]::Sin($pi2 * $n.f * $dt) * [Math]::Exp(-$dt * 7.8) +
                0.18 * [Math]::Sin($pi2 * ($n.f * 2.0) * $dt) * [Math]::Exp(-$dt * 15.0)
            )
        }
    }
    $s4[$i] = $v
}
Write-Wav (Join-Path $rawDir 'pago_clean_tone.wav') $s4

Get-ChildItem $rawDir -Filter '*.wav' | Select-Object Name, Length
