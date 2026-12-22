import pathlib
OUT=pathlib.Path(__file__).resolve().parent
FONT='font-family="system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"'
STYLE={"plain":("#ffffff","#94a3b8"),"full":("#e2e8f0","#64748b"),"target":("#dbeafe","#2563eb"),"proof":("#fef3c7","#d97706"),"computed":("#dcfce7","#16a34a")}
def node(cx,top,w,label,style="plain",h=30):
    fill,stroke=STYLE[style]
    return (f'<rect x="{cx-w/2}" y="{top}" width="{w}" height="{h}" rx="6" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>'
            f'<text x="{cx}" y="{top+h/2+4.5}" text-anchor="middle" font-size="13" fill="#0f172a">{label}</text>')
def edge(x1,y1,x2,y2): return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#94a3b8" stroke-width="1.5"/>'
def text(x,y,s,size=13,anchor="start",fill="#334155",weight="normal"): return f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" fill="{fill}" font-weight="{weight}">{s}</text>'
def svg(w,h,body,title,desc):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" role="img" aria-labelledby="t d" {FONT}>'
            f'<title id="t">{title}</title><desc id="d">{desc}</desc>'
            f'<rect x="0.5" y="0.5" width="{w-1}" height="{h-1}" rx="12" fill="#f8fafc" stroke="#e2e8f0"/>{body}</svg>\n')
LX=[60+i*92 for i in range(8)]; L1=[(LX[2*i]+LX[2*i+1])/2 for i in range(4)]; L2=[(L1[0]+L1[1])/2,(L1[2]+L1[3])/2]; R=(L2[0]+L2[1])/2
TOP={"root":56,"l2":122,"l1":188,"leaf":254}
def tree(styles):
    parts=[]
    parts+= [edge(R,TOP["root"]+30,L2[i],TOP["l2"]) for i in range(2)]
    parts+= [edge(L2[i//2],TOP["l2"]+30,L1[i],TOP["l1"]) for i in range(4)]
    parts+= [edge(L1[i//2],TOP["l1"]+30,LX[i],TOP["leaf"]) for i in range(8)]
    parts.append(node(R,TOP["root"],96,"root",styles.get("root","plain")))
    for i,lab in enumerate(["[0,4)","[4,8)"]): parts.append(node(L2[i],TOP["l2"],76,lab,styles.get(lab,"plain")))
    for i,lab in enumerate(["[0,2)","[2,4)","[4,6)","[6,8)"]): parts.append(node(L1[i],TOP["l1"],70,lab,styles.get(lab,"plain")))
    for i in range(8): parts.append(node(LX[i],TOP["leaf"],56,f"h{i}",styles.get(f"h{i}","plain")))
    parts+= [text(LX[i],306,f"entry {i}",12,"middle","#64748b") for i in range(8)]
    return "".join(parts)
def legend(y,items):
    out=[];x=28
    for style,label in items:
        fill,stroke=STYLE[style]
        out.append(f'<rect x="{x}" y="{y-11}" width="14" height="14" rx="3" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>')
        out.append(text(x+20,y,label,12)); x+=20+len(label)*6.6+28
    return "".join(out)
inc=tree({"h5":"target","h4":"proof","[6,8)":"proof","[0,4)":"proof","[4,6)":"computed","[4,8)":"computed","root":"computed"})
OUT.joinpath("inclusion-proof.svg").write_text(svg(760,380,
  text(28,32,"Proving entry 5 is in a tree of 8 entries",15,weight="600",fill="#0f172a")+inc+
  legend(342,[("target","the entry's leaf hash"),("proof","the proof: 3 hashes"),("computed","what the verifier recomputes")]),
  "An inclusion proof for entry 5 in a Merkle tree of 8 entries",
  "The proof is the sibling hashes h4, [6,8) and [0,4). From h5 and those three hashes the verifier recomputes [4,6), [4,8) and the root, and compares the root with the signed checkpoint."))
cons=tree({"h4":"proof","h5":"proof","[6,8)":"proof","[0,4)":"proof","[4,6)":"computed","[4,8)":"computed","root":"computed"})
bracket=(f'<path d="M {LX[0]-28} 318 L {LX[0]-28} 326 L {LX[4]+28} 326 L {LX[4]+28} 318" fill="none" stroke="#64748b" stroke-width="1.5"/>'
         +text((LX[0]+LX[4])/2,344,"the old tree of 5 entries: its root is H([0,4), h4)",12,"middle","#475569"))
OUT.joinpath("consistency-proof.svg").write_text(svg(760,440,
  text(28,32,"Proving the tree of 8 extends the tree of 5",15,weight="600",fill="#0f172a")+cons+bracket+
  legend(378,[("proof","the proof: 4 hashes"),("computed","recomputed for the new root")])+
  text(28,408,"The verifier rebuilds the old root from [0,4) and h4, and the new root from all four hashes. The new root",12)+
  text(28,426,"can only match if it was built on the same [0,4) and h4, so the first five entries must be unchanged.",12),
  "A consistency proof from a tree of 5 entries to a tree of 8",
  "The proof is h4, h5, [6,8) and [0,4). From [0,4) and h4 the verifier recomputes the old root of size 5; from all four it recomputes the new root of size 8. Both must match the two checkpoints."))
def cells(x,y,n,filled,style,cell=10,gap=2):
    fill,stroke=STYLE[style]
    return "".join(f'<rect x="{x+i*(cell+gap)}" y="{y}" width="{cell}" height="{cell+8}" rx="2" fill="{fill if i<filled else "#ffffff"}" stroke="{stroke}" stroke-width="1"/>' for i in range(n))
def tile_row(y,label,path,desc,filled,style):
    return (text(28,y+14,label,12,fill="#475569")+cells(150,y,16,filled,style)+
            text(150+16*12+14,y+9,path,13,fill="#0f172a",weight="600")+text(150+16*12+14,y+25,desc,12,fill="#475569"))
body=(text(28,32,"A log of 273 entries, as static files",15,weight="600",fill="#0f172a")+
 tile_row(56,"level 1","tile/1/000.p/1","1 hash: the root of the full level-0 tile",1,"computed")+
 tile_row(106,"level 0","tile/0/000","256 leaf hashes, full: never rewritten",16,"full")+
 tile_row(156,"level 0","tile/0/001.p/17","17 leaf hashes, partial: replaced as it fills",2,"proof")+
 tile_row(214,"entries","tile/entries/000","entries 0–255, full: never rewritten",16,"target")+
 tile_row(264,"entries","tile/entries/001.p/17","entries 256–272, partial",2,"proof")+
 text(28,320,"Each box stands for 16 hashes or entries; a tile holds up to 256. Full tiles never change, so they can be cached",12)+
 text(28,338,"forever. Partial tiles are superseded as the log grows. The checkpoint names the size and the root they add up to.",12))
OUT.joinpath("tiles.svg").write_text(svg(760,360,body,"The tile layout of a log with 273 entries",
 "Level 0 has one full tile of 256 leaf hashes and a partial tile of 17. Level 1 has one hash, the root of the full level-0 tile. Entry bundles mirror level 0: one full bundle of 256 entries and a partial bundle of 17."))
