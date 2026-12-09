"""Explicit conforming tetrahedral input; all coordinates are metres."""
from dataclasses import dataclass
import numpy as np


def tetrahedron_rule(order):
    """Positive normalized rules; the Duffy rule is independently testable."""
    if order == 1:
        return np.full((1, 4), .25), np.ones(1)
    if order == 2:
        small = (5 - np.sqrt(5)) / 20
        barycentric = np.full((4, 4), small)
        np.fill_diagonal(barycentric, 1 - 3*small)
        return barycentric, np.full(4, .25)
    if order != 3:
        raise ValueError("Supported quadrature orders are 1, 2 and 3")
    # Same Duffy change of variables documented in Warp's tetrahedral rule;
    # computed here without importing/initializing its native runtime.
    nodes, weights = np.polynomial.legendre.leggauss(3)
    nodes, weights = (nodes+1)/2, weights/2
    coordinates, result = [], []
    for x, wx in zip(nodes, weights, strict=True):
        for y, wy in zip(nodes, weights, strict=True):
            for z, wz in zip(nodes, weights, strict=True):
                p = [x, y*(1-x), z*(1-x)*(1-y)]
                coordinates.append([1-sum(p), *p])
                result.append(6*wx*wy*wz*(1-x)**2*(1-y))
    return np.array(coordinates), np.array(result)


def fixed_polarization(mesh, fixed_j):
    fixed_j = np.zeros_like(mesh.centers) if fixed_j is None else np.asarray(fixed_j, dtype=np.float64)
    if fixed_j.shape != mesh.centers.shape or not np.all(np.isfinite(fixed_j)):
        raise ValueError("Fixed polarization must be finite cell three-vectors in tesla")
    if np.any((mesh.steel == 1) & np.any(fixed_j != 0, axis=1)):
        raise ValueError("Permanent and soft-material regions must not overlap")
    return fixed_j


@dataclass
class TetMesh:
    vertices: np.ndarray
    cells: np.ndarray
    steel: np.ndarray
    order: int = 1
    quadrature_order: int | None = None

    def __post_init__(self):
        self.vertices = np.array(self.vertices, dtype=np.float64, copy=True)
        raw = np.asarray(self.cells)
        if raw.ndim != 2 or raw.shape[1:] != (4,) or not np.issubdtype(raw.dtype, np.integer):
            raise ValueError("Tetrahedron connectivity must be integer N by 4")
        if self.vertices.ndim != 2 or self.vertices.shape[1:] != (3,) or not np.all(np.isfinite(self.vertices)):
            raise ValueError("Vertices must be finite N by 3 SI coordinates")
        if not 0 < len(raw) <= 150_000 or raw.min() < 0 or raw.max() >= len(self.vertices):
            raise ValueError("Invalid connectivity or prototype cell cap exceeded")
        region = np.asarray(self.steel)
        if region.shape != (len(raw),) or np.any((region != 0) & (region != 1)):
            raise ValueError("Every cell needs an explicit air=0 or material=1 region")
        self.cells = np.array(raw, dtype=np.int32, copy=True)
        self.steel = np.array(region, dtype=np.int32, copy=True)
        if len(np.unique(np.sort(self.cells, axis=1), axis=0)) != len(self.cells):
            raise ValueError("Duplicate tetrahedra are prohibited")
        points = self.vertices[self.cells]
        edges = points[:, 1:] - points[:, :1]
        determinant = np.linalg.det(edges)
        if np.any(np.abs(determinant) <= np.linalg.norm(edges, axis=2).max(axis=1)**3 * 1e-12):
            raise ValueError("Degenerate tetrahedron")
        # Gradients satisfy sum(grad N)=0 and x.T @ grad N=I.
        gradients = np.empty((len(self.cells), 4, 3))
        gradients[:, 1:] = np.linalg.inv(edges).transpose(0, 2, 1)
        gradients[:, 0] = -gradients[:, 1:].sum(axis=1)
        self.gradients = gradients
        self.volumes = np.abs(determinant) / 6
        self.centers = points.mean(axis=1)
        faces = np.concatenate([self.cells[:, indices] for indices in ([0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3])])
        faces, count = np.unique(np.sort(faces, axis=1), axis=0, return_counts=True)
        if np.any(count > 2) or len(np.unique(self.cells)) != len(self.vertices):
            raise ValueError("Nonmanifold mesh or unused vertices")
        self.boundary = np.zeros(len(self.vertices), dtype=bool)
        self.boundary[np.unique(faces[count == 1])] = True
        if np.all(self.boundary):
            raise ValueError("Mesh requires at least one interior potential degree of freedom")
        if self.order not in (1, 2):
            raise ValueError("Prototype potential order must be 1 or 2")
        rule_order = self.order if self.quadrature_order is None else self.quadrature_order
        if rule_order < self.order:
            raise ValueError("Quadrature must not underintegrate the polynomial stiffness")
        barycentric, weights = tetrahedron_rule(rule_order)
        nodes_per_cell = 4 if self.order == 1 else 10
        if len(self.cells)*len(weights)*nodes_per_cell*3*8 > 512*1024**2:
            raise ValueError("Prototype quadrature geometry exceeds the 512 MiB cap")
        self.q_points = np.einsum("qi,eij->eqj", barycentric, points)
        self.q_volumes = self.volumes[:, None] * weights[None, :]
        if self.order == 1:
            self.dof_cells = self.cells
            self.dof_positions = self.vertices
            self.dof_boundary = self.boundary
            self.q_gradients = np.broadcast_to(self.gradients[:, None, :, :], (len(self.cells), len(weights), 4, 3)).copy()
        else:
            edge_pairs = np.array([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]])
            edges, inverse = np.unique(np.sort(self.cells[:, edge_pairs].reshape(-1, 2), axis=1), axis=0, return_inverse=True)
            self.dof_cells = np.column_stack([self.cells, inverse.reshape(-1, 6) + len(self.vertices)]).astype(np.int32)
            self.dof_positions = np.vstack([self.vertices, self.vertices[edges].mean(axis=1)])
            boundary_faces = faces[count == 1]
            surface_edges = {tuple(pair) for pair in np.sort(np.concatenate([
                boundary_faces[:, pair] for pair in ([0, 1], [0, 2], [1, 2])]), axis=1)}
            self.dof_boundary = np.r_[self.boundary, [tuple(pair) in surface_edges for pair in edges]]
            # Symmetric positive four-point rule: exact for quadratics. Source
            # and nonlinear fields are evaluated at every point, not centroids.
            vertex_gradients = (4*barycentric[None, :, :, None] - 1) * self.gradients[:, None, :, :]
            edge_gradients = np.stack([4*(barycentric[None, :, a, None]*self.gradients[:, None, b] +
                barycentric[None, :, b, None]*self.gradients[:, None, a]) for a, b in edge_pairs], axis=2)
            self.q_gradients = np.concatenate([vertex_gradients, edge_gradients], axis=2)


def cube_fixture(order=1, quadrature_order=None):
    """Twelve explicit tetrahedra around an interior point."""
    corners = np.array([[x, y, z] for x in (-.01, .01) for y in (-.01, .01) for z in (-.01, .01)])
    vertices = np.vstack([corners, [[0., 0., 0.]]])
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    cells = np.array([[8, a, b, c] for a, b, c, _ in faces] + [[8, a, c, d] for a, _, c, d in faces])
    return TetMesh(vertices, cells, np.ones(len(cells), dtype=np.int32), order=order, quadrature_order=quadrature_order)


def sphere_fixture(radius=.005, surface_h=.002, domain_radii=8., order=1, quadrature_order=None):
    """CPU-only Gmsh conforming sphere/air benchmark, not a production CAD path.

    Surface triangles approximate the sphere. Domain and geometric convergence
    must be measured separately; using the analytical CAD volume is not a pass.
    """
    if not (0 < surface_h <= radius and 3 <= domain_radii <= 20):
        raise ValueError("Invalid benchmark sizing")
    import gmsh
    if gmsh.isInitialized():
        raise RuntimeError("Use a separate process for this standalone Gmsh fixture")
    gmsh.initialize()
    try:
        gmsh.option.setNumber("General.Terminal", 0)
        gmsh.model.add("warp-sphere-verification")
        r = domain_radii * radius
        box = gmsh.model.occ.addBox(-r, -r, -r, 2*r, 2*r, 2*r)
        sphere = gmsh.model.occ.addSphere(0, 0, 0, radius)
        _, mapping = gmsh.model.occ.fragment([(3, box)], [(3, sphere)])
        gmsh.model.occ.synchronize()
        steel_ids = {tag for dim, tag in mapping[1] if dim == 3}
        gmsh.option.setNumber("Mesh.MeshSizeMin", surface_h)
        gmsh.option.setNumber("Mesh.MeshSizeMax", radius * 3)
        gmsh.option.setNumber("Mesh.MeshSizeFromCurvature", max(12, int(2*np.pi*radius/surface_h)))
        # Do not trust global IDs, node ordering or the order returned by OCC.
        gmsh.model.mesh.generate(3)
        tags, coordinates, _ = gmsh.model.mesh.getNodes()
        vertices = np.asarray(coordinates).reshape(-1, 3)
        lookup = {int(tag): i for i, tag in enumerate(tags)}
        cells, regions = [], []
        for _, volume in gmsh.model.getEntities(3):
            types, _, connectivity = gmsh.model.mesh.getElements(3, volume)
            for element_type, nodes in zip(types, connectivity, strict=True):
                if element_type != 4:
                    raise ValueError("Only first-order tetrahedron geometry is supported in this prototype")
                rows = np.asarray(nodes).reshape(-1, 4)
                cells.extend([[lookup[int(node)] for node in row] for row in rows])
                regions.extend([int(volume in steel_ids)] * len(rows))
        return TetMesh(vertices, cells, regions, order=order, quadrature_order=quadrature_order)
    finally:
        gmsh.finalize()
