"""Convert a local retrieval model into two deterministic, single-input Core ML programs."""
from pathlib import Path
import numpy as np
import torch,torch.nn as nn
import coremltools as ct
from transformers import ChineseCLIPModel, BertTokenizer, SiglipModel, GemmaTokenizer

def getmodel(folder, key):
 torch.set_num_threads(3)
 if key=='sig':
  model=SiglipModel.from_pretrained(folder,attn_implementation='eager',local_files_only=True).eval()
  tokens=GemmaTokenizer(vocab_file=str(folder/'tokenizer.model'),add_bos_token=False,add_eos_token=True,padding_side='right')
  return model,tokens,256,[.5]*3,[.5]*3
 model=ChineseCLIPModel.from_pretrained(folder,attn_implementation='eager',local_files_only=True,weights_only=True).eval()
 tokens=BertTokenizer(vocab_file=str(folder/'vocab.txt'),do_lower_case=True)
 return model,tokens,224,[0.48145466,0.4578275,0.40821073],[0.26862954,0.26130258,0.27577711]

from PIL import Image
torch.manual_seed(4)
torch.set_grad_enabled(False)
torch.backends.mha.set_fastpath_enabled(False)
class TextEncoder(nn.Module):
 def __init__(self,model,key):
  super().__init__()
  self.model=model
  self.key=key
 def forward(self,tokens):
  if self.key=='cn':
   # A finite mask prevents fp32.minimum from becoming negative infinity on ANE.
   encoder=self.model.text_model
   mask=(tokens==0).float()[:,None,None,:]*-10000.
   h=encoder.embeddings(input_ids=tokens,token_type_ids=torch.zeros_like(tokens))
   h=encoder.encoder(h,attention_mask=mask,return_dict=False)[0][:,0,:]
   features=self.model.text_projection(h)
  else: features=self.model.get_text_features(input_ids=tokens)
  return features.float()
class ImageEncoder(nn.Module):
 def __init__(self,model,m,s):
  super().__init__()
  self.model=model
  self.register_buffer('avg',torch.tensor(m).reshape(1,3,1,1))
  self.register_buffer('dev',torch.tensor(s).reshape(1,3,1,1))
 def forward(self,image):
  features=self.model.get_image_features(pixel_values=(image/255.-self.avg)/self.dev)
  return features.float()
def convert(folder,key,kind,out):
 model,tok,size,m,s=getmodel(folder,key)
 image=kind=='Vision'
 if image:
  encoder=ImageEncoder(model,m,s).eval()
  pil=Image.fromarray(np.random.default_rng(12).integers(0,255,(size,size,3),dtype=np.uint8))
  data=torch.tensor(np.asarray(pil).copy(),dtype=torch.float32).unsqueeze(0).permute(0,3,1,2).contiguous()
  input_type=ct.ImageType(name="image",shape=data.shape,color_layout=ct.colorlayout.RGB)
  inputs={'image':pil}
 else:
  encoder=TextEncoder(model,key).eval()
  data=tok(['翻开的书里有一只小猫'],padding='max_length',max_length=64,truncation=True,return_tensors='pt').input_ids.int()
  input_type=ct.TensorType(name="tokens",shape=data.shape,dtype=np.int32)
  inputs={'tokens':data.numpy()}
 traced=torch.jit.trace(encoder,data,strict=False,check_trace=False)
 source=encoder(data).cpu().numpy().ravel()
 if not image and key=='cn':
  orig=model.get_text_features(input_ids=data,attention_mask=(data!=0).int()).cpu().numpy().ravel()
  print("reference max diff",np.max(np.abs(source-orig)))
  assert np.allclose(source,orig,atol=.001)
 print('traced',kind,source[:6],torch.norm(torch.tensor(source)),flush=True)
 ml=ct.convert(traced,inputs=[input_type],outputs=[ct.TensorType(name="embedding",dtype=np.float32)],minimum_deployment_target=ct.target.macOS15,compute_precision=ct.precision.FLOAT16,convert_to="mlprogram",compute_units=ct.ComputeUnit.ALL)
 ml.short_description="Chinese-CLIP ViT-B/16" if key=='cn' else "SigLIP 2 Base 256"
 ml.author="OFA-Sys" if key=='cn' else 'Google'
 dest=Path(out,('Tokens' if kind=='Text' else kind)+'.mlpackage')
 ml.save(str(dest))
 val=ml.predict(inputs)['embedding'].astype(np.float32).ravel()
 similarity=np.dot(source,val)/(np.linalg.norm(source)*np.linalg.norm(val))
 print('prediction',kind,val[:6],np.linalg.norm(val),'similarity',similarity)
 if not (similarity>0.995):raise ValueError('Model parity failed')
 return dest
