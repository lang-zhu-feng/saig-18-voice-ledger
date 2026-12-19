$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$cases=Get-Content -LiteralPath "$PSScriptRoot\cases.json" -Encoding utf8 -Raw | ConvertFrom-Json
New-Item -ItemType Directory -Force "$PSScriptRoot\tests\audio" | Out-Null
$voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$voice.SelectVoice('Microsoft Huihui Desktop')
$voice.Rate=-1
$format=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$i=0
foreach($case in $cases) {
 $i++
 $voice.SetOutputToWaveFile("$PSScriptRoot\tests\audio\$i.wav",$format)
 $voice.Speak($case[0])
 $voice.SetOutputToNull()
}
$voice.Dispose()
