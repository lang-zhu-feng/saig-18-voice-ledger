from base import *
import wave, io
try:import numpy as np
except (ImportError,OSError):np=None
def available():
    import importlib.util
    return np is not None and importlib.util.find_spec("sherpa_onnx") is not None and all((ROOT/"model"/n).is_file() for n in ("model.int8.onnx","tokens.txt"))
_guard=threading.Lock()
_model=None
def hear(wav):
    global _model
    need(available(),'本机识别组件缺失，请运行安装依赖与模型.cmd。可先手填明细。',503)
    try:
        with wave.open(io.BytesIO(wav)) as src:
            rate=src.getframerate()
            need(src.getsampwidth()==2 and 8000<=rate<=96000 and src.getnchannels() in (1,2),'请使用 16 位 PCM WAV 文件')
            n=src.getnframes()
            need(rate*0.3<=n<=rate*45,'音频长度需在 0.3 至 45 秒之间')
            raw=src.readframes(n)
            need(len(raw)==2*n*src.getnchannels(),'音频不完整，请重选文件或手动录入。')
            a=np.frombuffer(raw,dtype='<i2').astype(np.float32).reshape((-1,src.getnchannels())).mean(axis=1)/32768
            need(np.max(np.abs(a))>.001,'没有检测到语音，请检查输入设备')
            if rate!=16000:a=np.interp(np.arange(0,len(a),rate/16000),np.arange(len(a)),a).astype(np.float32)
    except (wave.Error,EOFError,ValueError):raise Problem('请选择未损坏的 PCM WAV')
    with _guard:
        if _model is None:
            need(all((ROOT/'model'/name).is_file() for name in ('model.int8.onnx','tokens.txt')),
                 '本机模型缺失，请先安装模型。也可以手填明细。',503)
            try:
                import sherpa_onnx as s
                _model=s.OfflineRecognizer.from_paraformer(str(ROOT/'model/model.int8.onnx'),str(ROOT/'model/tokens.txt'),num_threads=2)
            except Exception:raise Problem('本机语音模型未就绪，请检查安装说明',503)
        stream=_model.create_stream()
        stream.accept_waveform(16000,a)
        _model.decode_stream(stream)
        return stream.result.text.strip()
if __name__=='__main__':
    for i in range(1,11):print(i,hear((ROOT/f'tests/audio/{i}.wav').read_bytes()))
