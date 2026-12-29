'use strict';
// Descriptive search cues are deliberately separate from factual context.
// Only the user query and visual cues enter the encoders. Dates aren't labels.
(() => {
  const terms=[];
  const add=(names,english,features,appearance,history='',source='',address='')=>{
    const aliases=names.split('/');
    terms.push({name:aliases[0],aliases,english,features,appearance,history,source,address});
  };
  const met='https://www.metmuseum.org/essays/';
  const vam='https://www.vam.ac.uk/articles/';
  const moma='https://www.moma.org/collection/terms/';
  add('工艺美术运动/工藝美術運動/美术工艺运动/arts and crafts movement/arts & crafts movement',
    'Arts and Crafts decorative design','植物纹样、手工质感、连贯的边饰','flat repeating botanical ornament, hand printed decorative pattern',
    '19 世纪后期的英国  设计者关注手工劳动，也重新考虑了日用品的制作方式。','V&A',vam+'arts-and-crafts-an-introduction');
  add('新艺术运动/新藝術運動/新艺术风格/art nouveau',
    'Art Nouveau design','有机曲线、花茎和连续边框','flowing whiplash curves, floral ornament and tendrils',
    '约 1890 至 1910 年  这种设计探索涉及建筑、工艺品和印刷品。','大都会艺术博物馆',met+'art-nouveau');
  add('装饰艺术运动/装饰艺术风格/裝飾藝術風格/art deco/art déco',
    'Art Deco design','阶梯形、放射线、几何装饰','stepped symmetrical geometric ornament, sunbursts and chevrons',
    '20 世纪二三十年代  从建筑立面到印刷品都可以看到对几何装饰的运用。','V&A',vam+'an-introduction-to-art-deco');
  add('未来主义/未來主義/futurism','Italian Futurist design','速度线、形体重复、斜向动势','diagonal lines of force, fragmented repeated forms in motion',
    '20 世纪初的意大利  速度与机器是这一运动的重要题材。','MoMA',moma+'futurism');
  add('达达主义/達達主義/达达派/dadaism/dada art/dada poster','Dada collage','剪报、拼贴、大小错落的文字','collaged newspaper clippings, type at irregular angles and scales',
    '第一次世界大战时期  达达艺术家也使用现成物、表演和偶然程序。','MoMA',moma+'dada');
  add('风格派/風格派/de stijl/新造型主义/新造型主義/neoplasticism',
    'Dutch De Stijl design','水平和垂直分割、原色色块','black horizontal and vertical lines with red blue and yellow rectangles on white',
    '1917 年的荷兰  同名杂志汇集了艺术家和建筑师。几何抽象是他们共同探索的方向。','MoMA',moma+'de-stijl');
  add('俄国构成主义/蘇俄構成主義/构成主义/構成主義/构成派/constructivism/constructivist',
    'Russian Constructivist graphic design','斜向构图、几何形、摄影蒙太奇','diagonal type and geometric shapes with photomontage, high contrast',
    '20 世纪初的俄国  这里采用平面设计常见的线索。构成主义还涉及雕塑和建筑。','MoMA',moma+'constructivism');
  add('包豪斯/包浩斯/包豪思/魏玛包豪斯/bauhaus',
    'Bauhaus modern design','基本几何形、非对称构图、简洁的字形','elementary geometric shapes, asymmetrical modernist composition and sans serif lettering',
    '1919 至 1933 年的德国  包豪斯是一所经历过多次迁校的设计学校，工坊涵盖家具、纺织、印刷等领域。','大都会艺术博物馆',met+'the-bauhaus-1919-1933');
  add('新字体排印/新字體排印/新排印运动/新版式运动/新字体运动/新印刷术/新排版运动/新印刷运动/neue typographie/new typography',
    'New Typography modernist print','不对称排版、粗细对比、无衬线字','asymmetric sans serif type, strong hierarchy, rules, red and black printing',
    '20 世纪二三十年代  欧洲现代主义设计师用新的排版方法组织印刷信息。','MoMA','https://www.moma.org/calendar/exhibitions/1013');
  add('超现实主义/超現實主義/超现实风格/surrealism/surrealist','Surrealist imagery','不合常理的尺度、梦境和物体组合','dreamlike scene with impossible scale and unexpected juxtaposed objects',
    '20 世纪 20 年代  超现实主义者在梦与潜意识中寻找创作素材。','MoMA',moma+'surrealism');
  add('瑞士风格/瑞士風格/瑞士平面设计/瑞士海报/瑞士设计风格/瑞士国际主义/国际主义平面设计/国际主义风格海报/国际字体风格/国际主义排版/国际主义平面风格/国际主义设计风格/国际主义版式/swiss design/swiss style/swiss poster/swiss grid/international typographic style',
    'Swiss International Typographic Style','网格、无衬线字、非对称排版','rigorous modular grid, asymmetric flush left sans serif typography and negative space',
    '20 世纪 50 年代的瑞士平面设计  网格帮助设计师安排文字与图片。这里指平面设计中的国际主义风格。','Poster House','https://access.posterhouse.org/exhibition/swiss-grid-2/');
  add('波普艺术/普普藝術/波普风格/波普风/pop art/pop-art',
    'Pop Art design','广告图像、漫画网点、重复色块','bold comic book dots, repeated consumer graphics and flat saturated color',
    '20 世纪五六十年代  英美艺术家从广告、漫画和消费品中取材。','MoMA',moma+'pop-art');
  add('欧普艺术/歐普藝術/欧普风格/光效应艺术/视幻艺术/op art/optical art',
    'Op Art design','高反差条纹、重复图形形成的视错觉','repeated high contrast lines bending into optical geometric illusions',
    '20 世纪 60 年代  视觉感知本身成为作品探索的主题。','MoMA',moma+'op-art');
  add('极少主义/极简主义/極簡主義/最低限艺术/minimalism/minimalist art',
    'Minimalist art','简明几何体、重复单元、有限的用色','repeated simple geometric modules, sparse industrial forms and limited color',
    '20 世纪 60 年代的美国艺术  极少主义的历史语境比今天泛称的简洁风格更具体。','MoMA',moma+'minimalism');
  add('后现代主义/後現代主義/后现代设计/postmodernism/postmodern design',
    'Postmodern design','历史装饰、夸张比例、材质混搭','playful historical ornament, unexpected proportions, contrasting materials',
    '20 世纪七八十年代  一些设计师借用其他年代的造型，重新组合熟悉的形式。','V&A',vam+'what-is-postmodernism');
  add('孟菲斯风格/孟菲斯風格/孟菲斯派/孟菲斯设计/孟菲斯小组/孟菲斯/memphis group/memphis design/memphis style/memphis milano',
    'Memphis Milano design','彩色几何形、碎线纹样、跳跃的组合','playful colorful geometric volumes, squiggle patterns, speckled surfaces',
    '1981 年的米兰  孟菲斯小组从家具和日常器物入手，尝试强烈的色彩与图案组合。','Design Museum','https://designmuseum.org/discover-design/all-stories/memphis-group-awful-or-awesome');
  add('浮世绘/浮世繪/ukiyo-e/ukiyo e','Japanese ukiyo-e woodblock print','木版套色、清晰轮廓、平涂色面','Japanese color woodblock prints with flat colors and clean contour lines',
    '日本江户时代  这里采用浮世绘木版画的特征，题材还包括演员、市井生活和风景。','大都会艺术博物馆',met+'woodblock-prints-in-the-ukiyo-e-style');
  add('月份牌/月曆廣告/老上海广告画','vintage Shanghai advertising calendar poster','画报插图、商品广告、日历栏','vintage illustrated Chinese advertisement with calendar, ornate lettering and painted figures',
    '清末至民国时期的上海  月份牌结合广告、图画和日历，在年画的发展中占有一席之地。','上海博物馆','https://www.shanghaimuseum.net/mu/frontend/pg/m/article/id/I00004483');

  // Production vocabulary. Prefer the longest expression, e.g. 总平面图 before 平面图.
  const craft=(aliases,english,features,appearance=english)=>add(aliases,english,features,appearance);
  craft('总平面图/總平面圖/场地总平/总平图/总平面/规划总图/site plan','architectural site plan','建筑轮廓、道路、场地边界','plan view of building footprints, paths, streets and trees');
  craft('平面图/平面圖/建筑平面图/建筑平面/楼层平面/平面布置图/户型图/floor plan','architectural floor plan','墙体、门扇开启线、房间分隔','orthographic plan drawing of rooms, walls and door swings from above');
  craft('剖面图/剖面圖/建筑剖面图/建筑剖面/剖切图/剖面/section drawing','architectural section drawing','切开的楼层、层高和内部结构','cut through a building showing stacked floors and interior structure');
  craft('立面图/立面圖/建筑立面图/建筑立面/建筑正立面/elevation drawing','architectural elevation drawing','正投影、门窗比例和外立面','flat orthographic facade line drawing showing rows of windows');
  craft('爆炸轴测/分解轴测/爆炸图/爆炸圖/分解图/exploded view/exploded axonometric','exploded axonometric drawing','分层悬置、部件对齐、连接线','layers separated along an axis with thin alignment lines between parts');
  craft('轴测图/軸測圖/建筑轴测图/建筑轴测/等轴测/等角图/等距视图/isometric drawing/axonometric','axonometric drawing','无消失点的平行投影、顶面与侧面','parallel projection drawing showing top and side faces');
  craft('剖透视/剖透視/section perspective','architectural section perspective','切面轮廓、内部透视与空间纵深');
  craft('鸟瞰图/鳥瞰圖/鸟瞰效果图','aerial perspective architectural rendering','高视点、场地俯视、透视纵深');
  craft('建筑模型/建築模型/实体模型/建筑沙盘/architectural model','photograph of an architectural scale model','微缩建筑、模型底座和材料质感');
  craft('白模/素模','white architectural massing model','白色体块、体积与阴影');
  craft('体块生成/形体生成/体量推演/体块推演','architectural massing process diagram','连续的体块变换、布尔切割与箭头');
  craft('建筑拼贴/建筑拼贴画','architectural collage rendering','建筑线稿与人物、树木、摄影素材叠合');
  craft('图底关系/图底分析/圖底關係/图底图/figure ground plan/figure-ground diagram','urban figure ground map','建筑与空地的黑白关系','black building footprints on white street space in a city map');
  craft('等高线/等高線/地形图/contour map','topographic contour map','沿地形起伏排列的等高线');
  craft('区位分析/區位分析/区位图','site location analysis map','多级地图与重点区位标记');
  craft('功能分区/功能分區/用地分析/用地规划','land use zoning plan','地块填色、用地边界和图例');
  craft('流线分析/流线图/流線圖/交通分析图/动线图/動線圖','circulation diagram','路径、箭头和节点','movement paths and directional arrows overlaying a plan');
  craft('城市肌理/街区肌理/街道肌理','urban fabric map of city blocks','路网、地块与街区纹理');
  craft('道路断面/街道剖面/街道断面','street cross section drawing','道路宽度、绿化带与两侧建筑');
  craft('手绘分析图/手绘建筑/建筑手绘/建筑速写','hand drawn architectural sketch','自由线条、透视草图、手写标记');
  craft('竞赛展板/设计展板/建筑展板/展板排版','architectural presentation board','图纸、分析图与说明文字的整版编排');
  craft('导视/導視/导向系统/环境导视/导示系统/wayfinding','wayfinding signage','方向箭头、图标与环境标牌');
  craft('信息图/資訊圖表/信息可视化/数据可视化/infographic','infographic with data visualization','图表、图标与说明文字');
  craft('桑基图/sankey diagram','Sankey flow diagram','不同宽度的带状连线和节点');
  craft('热力图/热度图/heat map/heatmap','heat map visualization','以渐变和色阶表示分布密度');
  craft('谱系图/系统树/树状图/樹狀圖','hierarchical tree diagram','分层节点和分支连线');
  craft('时间轴/时间线/時間軸/timeline graphic','timeline infographic','时间刻度与按顺序排列的事件');
craft('跨页/跨頁/内页排版/杂志内页/书的内页/书籍内页/双页展开/对开页/editorial spread/double page spread','two page editorial spread','摊开的左右两页、书脊与版心','open book with two facing pages of editorial typography');
  craft('书籍装帧/装帧设计/裝幀設計/书籍设计/书籍裝幀/book design','book design and binding','封面、书脊、内页及装订形式');
  craft('书封/书衣/书籍封面/书的封面/书封面/書籍封面/书的封皮/book cover','book cover design','封面图像、标题与书名排版');
  craft('书脊/書脊/book spine','book spine','书脊朝外、书名沿书身排列');
  craft('书口/書口/切口印刷/fore-edge painting','decorated book fore edge','书页外缘、叠放的页边和切口图案');
  craft('环衬/环扉/蝴蝶页/環襯/endpaper','decorative book endpapers','封面内侧与书芯衔接的纸张');
  craft('扉页/扉頁/title page','book title page','单页书名、作者和出版信息');
  craft('目录页/目錄頁/目录设计/table of contents','table of contents layout','章节名、层级与对应页码');
  craft('锁线装订/裸脊锁线/裸背装订/裸脊装订/裸线装订/exposed binding','exposed sewn book binding','露出的书帖与装订线');
  craft('骑马钉/騎馬釘/saddle stitch','saddle stitched booklet','对折书帖、书脊中缝的订书钉');
  craft('线装书/線裝書/中式线装','traditional Chinese stitched binding','书页一侧的穿孔和缝线');
  craft('活页装订/活页本/圈装/环装/ring binding','loose leaf ring binder','打孔纸页和金属或塑料环');
  craft('经折装/风琴折/手风琴折/蛇腹折/accordion fold','accordion folded book','连续正反折叠、展开成一列的纸页');
  craft('折页/折頁/三折页/折叠画册/trifold','folded brochure','折痕和连续版面');
  craft('镂空纸/镂空封面/模切/die cut/die-cut','die cut paper design','特殊轮廓、镂空窗口、叠层纸张');
  craft('烫金/燙金/金箔压印/gold foil stamping','gold foil stamping on paper','有金属反光的金色印纹');
  craft('压凹/压印/凹凸压印/击凸/起凸/浮雕压印/embossing/debossing','embossed and debossed print on paper','纸面起伏与细小的边缘阴影');
  craft('丝网印刷/丝印/網版印刷/screen printing/silkscreen','silkscreen print','实地色块和油墨覆盖');
  craft('孔版印刷/孔版套印/理想孔版/risograph/riso','risograph print','专色叠印、颗粒和轻微错位');
  craft('网点印刷/半调网点/半色调/網點/halftone','halftone dot printing','用大小或疏密不同的网点表现明暗');
  craft('木刻版画/木刻画/木版画/woodcut','woodcut print','反白刀痕、木纹与块面');
  craft('网格系统/栅格系统/网格排版/网格设计/模块化网格/版式网格/柵格系統/typographic grid/grid layout','modular grid typography','分栏、模块和对齐线');
  craft('通栏大图/满版照片/满版图片/满版/滿版/full bleed/full-bleed','full bleed photograph layout','图像延伸到页面边缘');
  craft('留白/负空间/負空間/大面积留白/negative space/white space','generous negative space in a composition','主体周围大面积空白');
  craft('竖排文字/竖排版/竪排/直排/豎排/vertical typography','vertical Chinese typography','汉字纵向排列、从上至下阅读');
  craft('无衬线/無襯線/黑体字/黑體字/sans serif/sans-serif','sans serif typography','简洁笔画、末端没有装饰脚');
  craft('衬线体/有衬线/襯線體/serif type','serif typography','笔画末端有衬线');
  craft('宋体/宋體/明朝体/明朝體','Chinese Song typeface','横细竖粗、横画末端的三角形');
  craft('字体海报/文字海报/纯文字排版/typographic poster','typographic poster','文字构成主要图形');
  craft('字体设计/字形设计/字体实验/字體設計/type design/lettering','custom lettering and type design','笔画形态、字面和字间关系');
  craft('字样标志/标准字/文字标志/字标/wordmark/logotype','wordmark logo','以品牌文字本身构成的标志');
  craft('标志设计/图形标志/品牌标志/标识设计/logo design','graphic logo design','简化图形与识别符号');
  craft('品牌视觉/视觉识别/品牌形象/品牌识别/品牌设计/品牌手册/visual identity/brand identity','brand visual identity system','标志、字体、颜色和多种应用物料');
  craft('样机/mockup/mock-up','graphic design product mockup','图案在实物表面的应用效果');
  craft('拼贴画/平面拼贴/图像拼贴/剪贴画/拼贴/collage','cut paper collage','剪切边缘、异质图像、叠放的纸片');
  craft('摄影蒙太奇/照片蒙太奇/photomontage','photomontage','裁切和重组的照片片段');
  craft('数字界面/用户界面/界面设计/交互界面/ui design','digital user interface','导航、控件和内容区域');
  craft('线框图/線框圖/界面草图/wireframe','user interface wireframe','低保真的页面区块与占位线条');
  craft('组件库/设计系统/design system','UI design system component library','成组的控件、颜色和文字样式');
  craft('仪表盘/数据看板/儀表板/dashboard','dashboard interface','多组数据、图表和筛选控件');
  craft('网页首屏/网站首屏/landing page/hero section','website hero section','主标题、主视觉与导航');
  craft('毛玻璃界面/玻璃拟态/玻璃态/glassmorphism','frosted glass interface','半透明面板、背景模糊和高光边缘');
  craft('拟物化/拟物设计/擬物化/skeuomorphism','skeuomorphic interface','实体材质、立体按钮和高光阴影');
  craft('手绘分镜/分镜手稿/分镜草图/手繪分鏡/storyboard sketch','hand drawn storyboard panels','连续画格和手绘镜头草图');
  craft('文字动效/动态文字/字体动效/动态字体/動態字體/kinetic typography','kinetic typography','随时间变化的字形、位置与尺度');
  craft('遮罩转场/遮罩过渡/蒙版转场/mask transition','mask wipe transition','前景轮廓遮挡、露出下一幅画面');
  craft('双重曝光/二次曝光/雙重曝光/double exposure','double exposure photograph','两幅影像在明暗区域重叠');
  craft('剪影人像/逆光人像/逆光下的人/人站在逆光里','silhouette of a person against bright light','明亮背景前的人物暗部轮廓');
  craft('伦勃朗光/伦勃朗布光/rembrandt lighting','portrait with Rembrandt lighting','面部明暗分区、暗侧眼下的三角形亮斑');
  craft('低调摄影/低调人像/低调布光/low-key lighting','low key photograph','暗色调占主导、局部亮部');
  craft('高调摄影/高调人像/高调布光/high-key lighting','high key photograph','大面积明亮背景、柔和阴影');
  craft('浅景深/淺景深/背景虚化/shallow depth of field','shallow depth of field photograph','主体清楚，前景或背景失焦');
  craft('微距摄影/微距镜头/微距/macro photography','macro photograph','细小对象和放大的表面纹理');
  craft('运动模糊/动态模糊/运动拖影/motion blur','motion blur photograph','运动方向上延伸的模糊轮廓');
  craft('长曝光/長曝光/long exposure','long exposure photograph','连续光轨或平滑的运动痕迹');
  craft('移轴摄影/移轴镜头/tilt-shift','tilt shift photograph with selective focus','带状清晰区域和微缩景观效果');
  craft('鱼眼镜头/魚眼鏡頭/fisheye','fisheye lens photograph','极广视角与弯曲的画面边缘');
  craft('垂直俯拍/俯拍/俯视镜头/顶拍/overhead shot/flat lay','directly overhead view','从上往下看物体的顶面');
  craft('仰拍/低角度镜头/虫视/low angle shot','low angle shot looking up','低视点、向上汇聚的线条');
  craft('荷兰角/荷兰式构图/倾斜镜头/dutch angle','Dutch angle shot','明显倾斜的地平线');
  craft('过肩镜头/过肩拍摄/过肩构图/over the shoulder shot','over the shoulder shot','前景肩部与面对镜头的主体');
  craft('大特写/局部特写/極特寫/extreme close up','extreme close up','局部细节占满画面');
  craft('消失点构图/一点透视/单点透视/一点透視/one point perspective','one point perspective','透视线汇聚于同一个消失点');
  craft('中心对称/对称构图/對稱構圖/symmetrical composition','symmetrical composition','沿中轴相互对应的主体和背景');
  craft('框式构图/框架构图/画中框/框中框/frame within a frame','frame within a frame composition','门窗或前景边缘围住主体');
  craft('白底红字/白底紅字','red text on a white background','白色背景上的红色文字');
  craft('黑底白字/黑底白字排版','white text on a black background','黑色背景上的白色文字');
  craft('白底黑字','black text on a white background','白色背景上的黑色文字');
  craft('红底白字/紅底白字','white text on a red background','红色背景上的白色文字');
const qualifiers=[
    ['海报/海報/招贴画/招贴','poster'],['书籍/书本/書籍','book'],['字体/文字/字體','typography'],
    ['包装/包裝','packaging'],['家具','furniture'],['建筑/建築','architecture'],['摄影/照片','photograph'],
    ['画册/畫冊','catalogue'],['杂志/雜誌','magazine'],['封面','cover'],['排版/版式','editorial layout'],
    ['手绘/手繪','hand drawn'],['胶片/膠片','analog film'],['彩色','colorful'],['黑白','black and white'],
    ['红色/紅色','red'],['黑色','black'],['白色','white'],['蓝色/藍色','blue'],['绿色/綠色','green'],
    ['黄色/黃色','yellow'],['紫色','purple'],['橙色','orange'],['灰色','gray'],['粉色','pink'],
    ['红黑/紅黑','red and black'],['黑红/黑紅','black and red'],['横版/横向','landscape'],['竖版/竖向','portrait format'],
    ['大字','large type'],['封底','back cover'],['插画/插畫','illustration'],['城市','urban'],['街道','street'],
    ['室内/室內','interior'],['景观/景觀','landscape'],['人物/人像','portrait'],['产品/產品','product'],
    ['标志/標誌','logo'],['办公/辦公','office'],['展览/展覽','exhibition'],['网页/網頁','website'],
    ['剪影','silhouette'],['地图/地圖','map'],['印刷','printed'],['展陈','exhibition display']
  ];
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const entries=terms.flatMap(term=>term.aliases.map(a=>[normalize(a),term])).sort((a,b)=>b[0].length-a[0].length);
  function analyze(input){
    const text=normalize(input).slice(0,350);
    if(!text)return null;
    const matches=[];
    let rest=text;
    for(const [phrase,term] of entries){
      const start=rest.indexOf(phrase);
      if(start<0||matches.includes(term))continue;
      const end=start+phrase.length;
      if(/[a-z]/.test(phrase[0])&&/[a-z]/.test(rest[start-1]||''))continue;
      if(/[a-z]/.test(phrase.at(-1))&&/[a-z]/.test(rest[end]||''))continue;
      if(/(排除|不含|不要|不想要|不是|非|without |not )\s*$/.test(rest.slice(0,start)))return null;
      matches.push(term);
      rest=rest.split(phrase).join(' ');
      if(matches.length===4)break;
    }
    if(!matches.length)return null;
    // Some aliases include the object. Never lose it when matching a style.
    let extras=[];
    if(matches.some(t=>t.history)&&/海报|海報|\bposter\b/.test(text))extras.push('poster');
    for(const [variants,word] of qualifiers)for(const part of variants.split('/')){
      if(!rest.includes(part))continue;
      extras.push(word);
      rest=rest.split(part).join(' ');
    }
    rest=rest.replace(/[、，,。]+|[的里和与及有]/g,' ').replace(/\s+/g,' ').trim();
    if(rest)extras.push(rest);
    const modifiers=Array.from(new Set(extras)).join(' ');
    const compose=key=>[modifiers,...matches.map(t=>t[key])].filter(Boolean).join(', ');
    const anchors=matches.flatMap(t=>t.aliases.filter(k=>k.length>1).slice(0,7).concat([t.english]));
    return {matches,cue:{prompt:compose('english'),visual:compose('appearance'),anchors:[...new Set(anchors)].slice(0,18)}};
  }
  const data={terms,analyze};
  if(typeof window==='undefined')globalThis.ReelmapVocabulary=data;
  if(typeof module!=='undefined'&&module.exports&&typeof window==='undefined')module.exports=data;
  if(typeof window==='undefined'||!window.jj)return;
  const {el,make,show,icon,safe,on}=window.jj;
  let rerun,raw='',enabled=true,matches=[];
  function guide(q,after){
    const query=[normalize(q),normalize(after)].join('\n');
    if(query!==raw){raw=query;enabled=true;}
    const first=analyze(q),second=analyze(after);
    matches=[...new Set([...(first?.matches||[]),...(second?.matches||[])])];
    show('interpretation',!!matches.length);
    if(!matches.length)return {assist:true};
    const names=matches.map(x=>x.name).join('、');
    const label=enabled?(matches.length===1?matches[0].features:names):'检索依据';
    el('explain').querySelector('span').textContent=label;
    el('explain').title=label+'  查看「'+names+'」的检索依据';
    el('explain').setAttribute('aria-label',el('explain').title);
    el('assistToggle').textContent=enabled?'按原词搜索':'使用设计术语';
    el('interpretation').classList.toggle('off',!enabled);
    return enabled?{assist:true,cue:first?.cue,secondCue:second?.cue}:{assist:false};
  }
  on('explain',()=>{
    const root=el('conceptBody');root.replaceChildren();
    for(const t of matches){
      const part=make('section');
      part.append(make('h3','',t.name),make('p','',t.features));
      if(t.history){
        const [context,note]=t.history.split('  ');
        part.append(make('div','history',context),make('p','',note));
        const link=make('button','evidence','阅读 '+t.source+' 的介绍');
        link.title=t.address;link.append(icon('out'));
        link.addEventListener('click',safe(()=>window.lens.source(t.address)));
        part.append(link);
      }
      root.append(part);
    }
    show('provenance',matches.some(t=>t.history));
    el('concept').showModal();
  });
  on('closeConcept',()=>el('concept').close());
  on('assistToggle',()=>{enabled=!enabled;rerun();});
  window.designLanguage={bind(action){rerun=action;},guide};
})();
