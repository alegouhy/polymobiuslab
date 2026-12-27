# polymöbiuslab

Spherical registration of cortical and other closed surfaces using polymöbius transformations, in the browser: https://alegouhy.github.io/polymobiuslab/

Load two surfaces, compute their spheres and feature maps, register them, inspect and compare the results, and save them. Everything is computed on your computer: the surfaces and maps are not sent anywhere.

It reads and writes FreeSurfer, GIFTI, VTK, VTP, PLY and OBJ surfaces, with their maps and regions. An example can be loaded from the first page.

## Masks

Each surface can have a mask: the part to use, such as the cortex without the medial wall. It is made from regions to leave out, or loaded (a FreeSurfer label, or a map that is 0 at the vertices to leave out). The maps are smoothed, searched and compared only inside; the scores too. Outside, the velocity field is interpolated from the border, so what is left out follows it smoothly. A mask is saved with the sphere, as `mask`.

## Results saved

The transformations (`.npz`), `registration.json` and, in both directions:

| file | for each vertex of the surface *a*, matched to the other surface *b* |
|---|---|
| `a_on_b` | its place on the sphere of *b* |
| `b_sulc_on_a`, … | the maps of *b* |
| `b_regions_on_a` | the regions of *b*, in the format they were loaded from |
| `b_surf_on_a_vertices` | the surface of *b* with the vertices and triangles of *a*: the same vertex is at the same place on both |
| `a_sulc_patch_corr_k3`, … | the correlation of a map with that of *b* over the k-ring of the vertex (k is in the name); not a number where one of them is constant, or outside the masks |
| `a_logdetJ` | log of the area change on the sphere, made by the registration |
| `a_grad_logdetJ` | ‖∇ log det J‖, the norm of its gradient, per unit of a sphere of radius 100: how abruptly the area change varies |
| `a_surf_area_change` | log of the area on the surface of *b* over that on *a*, differences of size included |

*a* and *b* are `mov` (the moving surface) and `ref` (the reference), and the reverse: `mov_on_ref`, `ref_sulc_on_mov`… The logarithms are natural, positive where the area is larger on *b*.

## Citation

A. Legouhy, K. Heuer, K. Martinez-Anhom, N. Traut, E. Maikranz, R. Toro. *Block-matching registration on the sphere using polymöbius transformations*. arXiv:2612.31741, 2026. https://doi.org/10.48550/arXiv.2612.31741

## Licence

[PolyForm Noncommercial License 1.0.0](LICENSE.txt): free for non-commercial use, which includes any use by public research organisations, educational institutions, public health organisations and charities. Commercial use requires prior agreement, also to train, fine-tune or evaluate machine-learning models on the software, its code or its documentation (see [NOTICE.txt](NOTICE.txt)). Contact: Antoine Legouhy, [alegouhy@proton.me](mailto:alegouhy@proton.me).
