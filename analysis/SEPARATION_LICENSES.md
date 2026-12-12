# Local source separation

The application uses audio-separator 0.49.1 (MIT) and its dependencies in an
independent runtime. Package license files are retained in site-packages/*.dist-info.
Ultimate Vocal Remover (UVR) and its contributors are credited for the model ecosystem
and separation implementations used by audio-separator.

- https://github.com/nomadkaraoke/python-audio-separator/tree/v0.49.1
- https://github.com/Anjok07/ultimatevocalremovergui
- https://github.com/lucidrains/BS-RoFormer

Model weights are not embedded in the application. They are downloaded on demand
from upstream with pinned SHA-256 digests in separation-models.json.

Mel-Band: Kimberley Jensen's model card declares MIT. The pinned checkpoint is
byte-identical to MelBandRoformer.ckpt from the author repository:
https://huggingface.co/KimberleyJSN/melbandroformer

BS-RoFormer: Viperx model 317. The complete weight redistribution terms have not
been independently confirmed. This application does not redistribute its weights
inside the bundle. Upstream distribution:
https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models

Architecture/library licenses and weight licenses are distinct. No claim is made
that every model hosted by UVR has the same license as the inference code.
