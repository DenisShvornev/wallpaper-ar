import SwiftUI
import ARKit
import RoomPlan
import SceneKit
import JavaScriptCore
import simd

@main
struct WallpaperARApp: App {
    var body: some Scene {
        WindowGroup { ScannerRoot().ignoresSafeArea() }
    }
}

struct ScannerRoot: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ScannerController { ScannerController() }
    func updateUIViewController(_ controller: ScannerController, context: Context) {}
}

struct WallResult: Codable {
    let id: String
    let width: Double
    let height: Double
    let area: Double
    let source: String
    let confidence: String
}

final class ScannerController: UIViewController, RoomCaptureViewDelegate, ARSessionDelegate {
    private var roomView: RoomCaptureView?
    private var arView: ARSCNView?
    private var engine: GeometryEngine?
    private var results: [WallResult] = []
    private var lastFrame: TimeInterval = 0
    private var locked = false
    private var recording = false
    private let titleLabel = UILabel()
    private let detailLabel = UILabel()
    private let actionButton = UIButton(type: .system)
    private let exportButton = UIButton(type: .system)
    private var planeNode: SCNNode?
    private var lastCorners: [[Double]] = []

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.06, green: 0.10, blue: 0.09, alpha: 1)
        if RoomCaptureSession.isSupported {
            let capture = RoomCaptureView(frame: view.bounds)
            capture.translatesAutoresizingMaskIntoConstraints = false
            capture.delegate = self
            roomView = capture
            attach(capture)
            setupHUD()
            updateHUD("RoomPlan · LiDAR", "Нажмите «Начать», затем плавно осмотрите помещение. Углы отмечать не нужно.")
        } else if ARWorldTrackingConfiguration.isSupported {
            let scene = ARSCNView(frame: view.bounds)
            scene.translatesAutoresizingMaskIntoConstraints = false
            scene.scene = SCNScene()
            scene.automaticallyUpdatesLighting = true
            scene.session.delegate = self
            scene.session.delegateQueue = .main
            arView = scene
            attach(scene)
            setupHUD()
            do { engine = try GeometryEngine() }
            catch { updateHUD("Ошибка геометрии", error.localizedDescription); actionButton.isEnabled = false; return }
            updateHUD("ARKit · без LiDAR", "Наведите камеру на стену и её соседние поверхности. Размеры только после подтверждения всех границ.")
        } else {
            setupHUD()
            updateHUD("Устройство не поддерживается", "Для измерения нужен ARKit с отслеживанием положения камеры.")
            actionButton.isEnabled = false
        }
    }

    private func attach(_ content: UIView) {
        view.addSubview(content)
        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: view.topAnchor),
            content.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
    }
    private func setupHUD() {
        titleLabel.font = .systemFont(ofSize: 20, weight: .semibold)
        titleLabel.textColor = .white
        titleLabel.numberOfLines = 0
        detailLabel.font = .systemFont(ofSize: 15)
        detailLabel.textColor = .white
        detailLabel.numberOfLines = 0
        actionButton.setTitle("Начать", for: .normal)
        exportButton.setTitle("Экспорт измерений", for: .normal)
        exportButton.isEnabled = false
        actionButton.addTarget(self, action: #selector(action), for: .touchUpInside)
        exportButton.addTarget(self, action: #selector(export), for: .touchUpInside)
        let buttons = UIStackView(arrangedSubviews: [actionButton, exportButton])
        buttons.axis = .horizontal
        buttons.distribution = .fillEqually
        let stack = UIStackView(arrangedSubviews: [titleLabel, detailLabel, buttons])
        stack.axis = .vertical
        stack.spacing = 12
        stack.isLayoutMarginsRelativeArrangement = true
        stack.layoutMargins = UIEdgeInsets(top: 15, left: 16, bottom: 12, right: 16)
        stack.backgroundColor = UIColor(white: 0.06, alpha: 0.91)
        stack.layer.cornerRadius = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
            stack.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8)
        ])
    }
    private func updateHUD(_ title: String, _ detail: String) {
        titleLabel.text = title
        detailLabel.text = detail
    }
    @objc private func action() {
        if let roomView {
            if recording {
                recording = false
                actionButton.isEnabled = false
                updateHUD("Обработка помещения", "RoomPlan строит итоговую геометрию.")
                roomView.captureSession.stop()
            } else {
                results = []
                exportButton.isEnabled = false
                roomView.captureSession.run(configuration: RoomCaptureSession.Configuration())
                recording = true
                actionButton.setTitle("Завершить обзор", for: .normal)
                updateHUD("Сканирование помещения", "Плавно осмотрите пол, потолок и стены.")
            }
        } else if let arView {
            if recording {
                locked = false
                engine?.reset()
                planeNode?.removeFromParentNode()
                planeNode = nil
                lastCorners = []
                updateHUD("Поиск следующей стены", "Наведите камеру на другую стену.")
                return
            }
            let configuration = ARWorldTrackingConfiguration()
            configuration.worldAlignment = .gravity
            configuration.planeDetection = [.horizontal, .vertical]
            arView.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
            recording = true
            locked = false
            actionButton.setTitle("Другая стена", for: .normal)
            updateHUD("Сканирование ARKit", "Плавно осмотрите стену и четыре её границы.")
        }
    }
    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        if let error {
            DispatchQueue.main.async { self.updateHUD("Ошибка RoomPlan", error.localizedDescription); self.actionButton.isEnabled = true; self.actionButton.setTitle("Повторить", for: .normal) }
            return false
        }
        return true
    }
    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        DispatchQueue.main.async {
            self.actionButton.isEnabled = true
            self.actionButton.setTitle("Новый обзор", for: .normal)
            if let error { self.updateHUD("Ошибка RoomPlan", error.localizedDescription); return }
            self.results = processedResult.walls.compactMap { wall in
                let d = wall.dimensions
                guard d.x.isFinite, d.y.isFinite, d.x > 0.3, d.y > 0.5 else { return nil }
                return WallResult(id: wall.identifier.uuidString, width: Double(d.x), height: Double(d.y),
                                  area: Double(d.x) * Double(d.y), source: "RoomPlan",
                                  confidence: String(describing: wall.confidence))
            }
            self.exportButton.isEnabled = !self.results.isEmpty
            let rows = self.results.enumerated().map { index, wall in
                String(format: "%d. %.2f × %.2f м · %.2f м² (%@)", index + 1, wall.width, wall.height, wall.area, wall.confidence)
            }
            self.updateHUD("Найдено стен: \(self.results.count)", rows.isEmpty ? "Не удалось получить размеры. Повторите обзор." : rows.joined(separator: "\n"))
        }
    }

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        guard recording, let scene = arView, let engine, frame.timestamp - lastFrame >= 0.25 else { return }
        lastFrame = frame.timestamp
        guard case .normal = frame.camera.trackingState else {
            planeNode?.isHidden = true
            if !locked { engine.pause(); updateHUD("Уточняем положение камеры", "Плавно продолжайте обзор при хорошем освещении.") }
            return
        }
        if locked {
            planeNode?.isHidden = false
            return
        }
        let rows: [[String: Any]] = frame.anchors.compactMap { anchor in
            guard let p = anchor as? ARPlaneAnchor else { return nil }
            let label = String(describing: p.classification).lowercased()
            // Reject classified furniture and openings; unclassified geometry
            // still has to pass the four-boundary intersection gate.
            guard !["table", "seat", "chair", "door", "window"].contains(where: { label.contains($0) }) else { return nil }
            let vertices = Array(p.geometry.boundaryVertices).map { v -> [Double] in
                let q = p.transform * SIMD4<Float>(v.x, v.y, v.z, 1)
                return [Double(q.x), Double(q.y), Double(q.z)]
            }
            guard vertices.count >= 3 else { return nil }
            let n = p.transform.columns.1
            return ["id": p.identifier.uuidString, "vertices": vertices, "normal": [Double(n.x), Double(n.y), Double(n.z)], "label": label]
        }
        let transform = frame.camera.transform
        let camera: [String: [Double]] = [
            "position": [Double(transform.columns.3.x), Double(transform.columns.3.y), Double(transform.columns.3.z)],
            "forward": [-Double(transform.columns.2.x), -Double(transform.columns.2.y), -Double(transform.columns.2.z)]
        ]
        guard let wall = engine.update(rows, camera, frame.timestamp * 1000) else {
            planeNode?.isHidden = true
            updateHUD("Поиск устойчивой стены", "Осмотрите стыки со смежными стенами, полом и потолком.")
            return
        }
        if wall.visible { draw(wall, in: scene) } else { planeNode?.isHidden = true }
        let missing = ["left":"левая", "right":"правая", "top":"верх", "bottom":"низ"].compactMap { key, label in
            (wall.confidence[key] ?? 0) < 0.85 ? label : nil
        }.sorted()
        if wall.stable {
            locked = true
            let result = WallResult(id: UUID().uuidString, width: wall.width, height: wall.height, area: wall.area, source: "ARKit", confidence: "stable-boundaries")
            results.append(result)
            exportButton.isEnabled = true
            updateHUD("Стена измерена", String(format: "%.2f × %.2f м · %.2f м²\nПроверьте точность перед расчётом материалов.", result.width, result.height, result.area))
        } else {
            updateHUD(wall.complete ? "Проверка стабильности" : "Стена выбрана", missing.isEmpty ? "Немного переместите телефон вдоль стены." : "Продолжайте обзор. Не найдены: " + missing.joined(separator: ", "))
        }
    }

    private func draw(_ wall: NativeWall, in scene: ARSCNView) {
        guard wall.corners.count == 4, wall.corners.allSatisfy({ $0.count == 3 }) else { return }
        if !wall.stable, lastCorners.count == 4, zip(lastCorners, wall.corners).allSatisfy({ pair in
            zip(pair.0, pair.1).allSatisfy { abs($0.0 - $0.1) < 0.04 }
        }) { planeNode?.isHidden = false; return }
        let vertices = wall.corners.map { SCNVector3(Float($0[0]), Float($0[1]), Float($0[2])) }
        let source = SCNGeometrySource(vertices: vertices)
        let element = SCNGeometryElement(indices: [Int32(0), 1, 2, 0, 2, 3], primitiveType: .triangles)
        let geometry = SCNGeometry(sources: [source], elements: [element])
        let material = SCNMaterial()
        material.diffuse.contents = UIColor.systemTeal.withAlphaComponent(wall.stable ? 0.35 : 0.15)
        material.isDoubleSided = true
        material.lightingModel = .constant
        material.writesToDepthBuffer = false
        geometry.materials = [material]
        if let node = planeNode { node.geometry = geometry; node.isHidden = false }
        else { let node = SCNNode(geometry: geometry); scene.scene.rootNode.addChildNode(node); planeNode = node }
        lastCorners = wall.corners
    }

    func sessionWasInterrupted(_ session: ARSession) {
        planeNode?.isHidden = true
        locked = false
        engine?.reset()
        updateHUD("Сеанс прерван", "После восстановления начните новый обзор.")
    }
    func sessionInterruptionEnded(_ session: ARSession) {
        if let arView {
            let c = ARWorldTrackingConfiguration()
            c.planeDetection = [.horizontal, .vertical]
            arView.session.run(c, options: [.resetTracking, .removeExistingAnchors])
        }
    }
    func session(_ session: ARSession, didFailWithError error: Error) {
        recording = false
        locked = false
        planeNode?.removeFromParentNode(); planeNode = nil
        engine?.reset()
        actionButton.setTitle("Повторить", for: .normal)
        updateHUD("Ошибка ARKit", error.localizedDescription)
    }
    @objc private func export() {
        guard !results.isEmpty, let data = try? JSONEncoder().encode(results) else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("wallpaper-walls.json")
        do {
            try data.write(to: url, options: .atomic)
            let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            share.popoverPresentationController?.sourceView = exportButton
            share.popoverPresentationController?.sourceRect = exportButton.bounds
            present(share, animated: true)
        } catch { updateHUD("Не удалось экспортировать", error.localizedDescription) }
    }
    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        if recording {
            arView?.session.pause()
            roomView?.captureSession.stop()
            recording = false
        }
    }
}

struct NativeWall: Decodable {
    let width: Double
    let height: Double
    let area: Double
    let complete: Bool
    let stable: Bool
    let visible: Bool
    let confidence: [String: Double]
    let corners: [[Double]]
}

// Native ARKit supplies the metric world coordinates. Reuse the same tested
// boundary and stable-target mathematics as the PWA without browser VIO.
final class GeometryEngine {
    let context: JSContext
    init() throws {
        guard let context = JSContext() else { throw NSError(domain: "Geometry", code: 1) }
        self.context = context
        func source(_ name: String) throws -> String {
            guard let url = Bundle.main.url(forResource: name, withExtension: "js") else {
                throw NSError(domain: "Geometry", code: 2, userInfo: [NSLocalizedDescriptionKey: "Missing " + name])
            }
            return try String(contentsOf: url, encoding: .utf8).components(separatedBy: "\n")
                .filter { !$0.hasPrefix("import ") && !$0.hasPrefix("export {") }
                .map { $0.replacingOccurrences(of: "^export ", with: "", options: .regularExpression) }
                .joined(separator: "\n")
        }
        let geo = try source("geometry")
        let scan = try source("scan-state")
        let script = """
        const Geometry=(()=>{ \(geo)
          return {dot,norm,sub,unit,add,resolveWall,rank,planeFromWorld}; })();
        const Core=(()=>{const {dot,norm,sub,unit,add,resolveWall,rank}=Geometry;
          \(scan)
          return {PlaneMemory,WallScan}; })();
        let memory=new Core.PlaneMemory(), scanner=new Core.WallScan();
        function resetScan(){memory.clear();scanner.reset();}
        function pauseScan(){scanner.pause();}
        function scanNative(rows,camera,t){
          const planes=rows.map(p=>Geometry.planeFromWorld(p.id,p.vertices,p.normal,p.label)).filter(Boolean);
          const wall=scanner.update(memory.update(planes,t),camera,t);
          return wall?JSON.stringify(wall):null;
        }
        """
        context.evaluateScript(script)
        if let error = context.exception?.toString() {
            throw NSError(domain: "Geometry", code: 3, userInfo: [NSLocalizedDescriptionKey: error])
        }
    }
    func reset() { context.objectForKeyedSubscript("resetScan")?.call(withArguments: []) }
    func pause() { context.objectForKeyedSubscript("pauseScan")?.call(withArguments: []) }
    func update(_ rows: [[String: Any]], _ camera: [String: [Double]], _ t: Double) -> NativeWall? {
        guard let result = context.objectForKeyedSubscript("scanNative")?.call(withArguments: [rows, camera, t]),
              !result.isNull, !result.isUndefined, let json = result.toString(), let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(NativeWall.self, from: data)
    }
}
