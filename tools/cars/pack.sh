for k in "$@"; do python3 cars.py $k || exit 1; npx gltfpack -i ${k}0.glb -o $k.glb -cc -kn -km -vp 14 -si 0.55 | tail -1; ls -la $k.glb; done
