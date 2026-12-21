package vn.unit.affordability.financial.controller;

import vn.unit.affordability.financial.service.AffordabilityCalculationOrchestrator;
import vn.unit.affordability.financial.service.FormalCalculationGate;
import vn.unit.affordability.financial.dto.FormalCalculationGateResult;
import vn.unit.affordability.financial.service.TemplateExplanationGenerator;
import vn.unit.affordability.financial.dto.TemplateExplanationReport;
import vn.unit.affordability.financial.dto.VersionedCalculationSnapshot;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.dto.ApiResponse;

@RestController
@RequestMapping("/api/v1/financial/v2")
@RequiredArgsConstructor
@Tag(name = "Financial Explanation & Gate", description = "Template-based explanation (M AI 03) and formal calculation gate (KAN-384)")
public class ExplanationController {

    private final AffordabilityCalculationOrchestrator orchestrator;
    private final TemplateExplanationGenerator explanationGenerator;
    private final FormalCalculationGate formalCalculationGate;

    @GetMapping("/dossiers/{dossierId}/versions/latest/explanation")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Sinh văn bản giải trình theo khuôn mẫu cố định M AI 03 trực tiếp từ snapshot đã tính (KAN-415, KAN-416)")
    public ResponseEntity<ApiResponse<TemplateExplanationReport>> getLatestExplanation(
            @PathVariable String dossierId) {
        VersionedCalculationSnapshot latest = orchestrator.getLatestVersion(dossierId);
        TemplateExplanationReport report = explanationGenerator.generate(latest);
        return ResponseEntity.ok(ApiResponse.success(report));
    }

    @GetMapping("/dossiers/{dossierId}/versions/latest/gate-status")
    @PreAuthorize("hasAnyRole('MAKER', 'CHECKER', 'ADMIN')")
    @Operation(summary = "Kiểm tra cổng chặn tính toán chính thức đối với hồ sơ thiếu dữ liệu trọng yếu (KAN-417)")
    public ResponseEntity<ApiResponse<FormalCalculationGateResult>> getLatestGateStatus(
            @PathVariable String dossierId) {
        VersionedCalculationSnapshot latest = orchestrator.getLatestVersion(dossierId);
        FormalCalculationGateResult gate = formalCalculationGate.evaluateGate(latest);
        return ResponseEntity.ok(ApiResponse.success(gate));
    }
}
