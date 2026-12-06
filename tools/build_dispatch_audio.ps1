param([string]$Voice = 'Microsoft Pattara')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$project = Split-Path -Parent $PSScriptRoot
$output = Join-Path $project 'web\dispatch-audio'
New-Item -Path $output -ItemType Directory -Force | Out-Null
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
    16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono
)
$lines = [ordered]@{
    open = 'สวัสดีค่ะ สายทดลองแคร์คอล เล่าได้เลยค่ะ เกิดอะไรขึ้น'
    medical = 'ขอทวนค่ะ ส่งไปที่การแพทย์ฉุกเฉิน ใช่ไหมคะ ตอบว่าใช่ หรือไม่ใช่ได้เลยค่ะ'
    danger = 'ขอทวนค่ะ ส่งไปที่ตำรวจรับแจ้งเหตุด่วนเหตุร้าย ใช่ไหมคะ ตอบว่าใช่ หรือไม่ใช่ได้เลยค่ะ'
    fire = 'ขอทวนค่ะ ส่งไปที่หน่วยดับเพลิงกรุงเทพ ใช่ไหมคะ ตอบว่าใช่ หรือไม่ใช่ได้เลยค่ะ'
    social = 'ขอทวนค่ะ ส่งไปที่ศูนย์ช่วยเหลือสังคม ใช่ไหมคะ ตอบว่าใช่ หรือไม่ใช่ได้เลยค่ะ'
    human = 'ยังไม่แน่ใจว่าควรส่งไปหน่วยงานไหน ให้เจ้าหน้าที่ช่วยฟังไหมคะ ตอบว่าใช่ หรือไม่ใช่ได้เลยค่ะ'
    location = 'เหตุสมมตินี้อยู่ใกล้อะไรคะ ลองบอกจุดสังเกต หรือพูดว่าไม่ทราบก็ได้ค่ะ'
    handoff = 'กำลังจำลองการส่งสาย กรุณารอสักครู่นะคะ'
    connected = 'สวัสดีค่ะ เจ้าหน้าที่ปลายทางจำลองรับช่วงแล้ว การทดลองส่งสายเสร็จแล้วค่ะ'
    retry = 'ยังฟังไม่ชัดค่ะ ลองพูดอีกครั้งได้เลยนะคะ'
    pause = 'ยังไม่ได้ยินคำตอบค่ะ ขอพักการฟังไว้ก่อน คุณสามารถฟังคำถามอีกครั้งหรือวางสายได้ค่ะ'
}

$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $synth.SelectVoice($Voice)
    $synth.Rate = 0
    foreach ($line in $lines.GetEnumerator()) {
        $synth.SetOutputToWaveFile((Join-Path $output "$($line.Key).wav"), $format)
        $synth.Speak($line.Value)
        $synth.SetOutputToNull()
    }
} finally {
    $synth.Dispose()
}
