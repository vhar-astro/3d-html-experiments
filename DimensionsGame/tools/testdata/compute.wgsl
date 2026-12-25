// ---- compute: override, workgroup var, atomics (compile-checked only) --------
diagnostic(off, derivative_uniformity);
override WG_SIZE : u32 = 64;
const TILE = 8u;
struct Counter { total : atomic<u32>, spare : u32 }
@group(0) @binding(0) var<storage, read_write> counter : Counter;
@group(0) @binding(1) var<storage, read_write> outBuf : array<vec4f>;
var<workgroup> shared_sum : array<f32, 64>;

@compute @workgroup_size(WG_SIZE, 1, 1)
fn cs(@builtin(global_invocation_id) gid : vec3u, @builtin(local_invocation_index) li : u32) {
  shared_sum[li % 64u] = f32(gid.x) * 0.5;
  workgroupBarrier();
  let s = shared_sum[(li + 1u) % 64u];
  let old = atomicAdd(&counter.total, 1u);
  outBuf[gid.x % TILE] = vec4f(s, f32(old), 0.0, 1.0);
}
