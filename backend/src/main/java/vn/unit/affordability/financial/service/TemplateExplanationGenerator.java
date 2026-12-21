package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.AffordabilityCalculationResult;
import vn.unit.affordability.financial.dto.BlockedReasonItem;
import vn.unit.affordability.financial.dto.ExactRatio;
import vn.unit.affordability.financial.dto.FormalCalculationGateResult;
import vn.unit.affordability.financial.dto.IncomeLedgerResult;
import vn.unit.affordability.financial.dto.MonthlyIncomeLedgerEntry;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.dto.ScenarioSummaryResult;
import vn.unit.affordability.financial.enums.ScenarioType;
import vn.unit.affordability.financial.util.StrictDecimalParser;
import vn.unit.affordability.financial.dto.TemplateExplanationReport;
import vn.unit.affordability.financial.dto.VersionedCalculationSnapshot;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Deterministic M AI 03 template explanation generator (RFP p. 8, Jira KAN-415 & KAN-416):
 * - Builds Income Bridge, Excluded Items, Liability/Evidence Gaps, and Scenario Narrative
 *   strictly from an already-computed VersionedCalculationSnapshot.
 * - Never invents employment, debts, figures, or credit approval/rejection advice.
 */
@Component
@RequiredArgsConstructor
public class TemplateExplanationGenerator {

    public static final String TEMPLATE_VERSION = "M-AI-03-TEMPLATE-V1";

    public static final String COMPLIANCE_DISCLAIMER =
            "Lưu ý tuân thủ (RFP UNIT Vietnam): Kết quả phân tích và nhãn chính sách "
                    + "(POLICY_MET / POLICY_EXCEPTION / MANUAL_REVIEW / INSUFFICIENT_EVIDENCE / OUT_OF_SCOPE) "
                    + "chỉ phục vụ công tác rà soát của Maker/Checker, KHÔNG phải là quyết định phê duyệt "
                    + "hay từ chối cấp tín dụng. Quyết định tín dụng thuộc thẩm quyền và quy trình độc lập của ngân hàng.";

    private final FormalCalculationGate formalCalculationGate;

    public TemplateExplanationReport generate(VersionedCalculationSnapshot snapshot) {
        if (snapshot == null) {
            throw new IllegalArgumentException("VersionedCalculationSnapshot must not be null");
        }
        if (snapshot.getInputHash() == null || snapshot.getInputHash().isBlank()
                || snapshot.getCalculationRunId() == null || snapshot.getCalculationRunId().isBlank()
                || snapshot.getCalculationResult() == null) {
            throw new IllegalArgumentException(
                    "Snapshot must contain pinned inputHash, calculationRunId, and calculationResult (KAN-416)");
        }

        FormalCalculationGateResult gate = formalCalculationGate.evaluateGate(snapshot);

        String incomeBridge = buildIncomeBridgeSection(snapshot.getIncomeLedgerResult());
        String excludedItems = buildExcludedItemsSection(snapshot.getIncomeLedgerResult());
        String gapsSection = buildLiabilityAndEvidenceGapsSection(gate);
        String scenarioSection = buildScenarioNarrativeSection(snapshot.getCalculationResult(), gate);

        String rendered = buildFullMarkdown(snapshot, gate, incomeBridge, excludedItems, gapsSection, scenarioSection);

        return TemplateExplanationReport.builder()
                .templateVersion(TEMPLATE_VERSION)
                .dossierId(snapshot.getDossierId())
                .analysisVersion(snapshot.getAnalysisVersion())
                .inputSnapshotId(snapshot.getInputSnapshotId())
                .inputHash(snapshot.getInputHash())
                .calculationRunId(snapshot.getCalculationRunId())
                .codeVersion(snapshot.getCodeVersion())
                .policyVersion(snapshot.getPolicyVersion())
                .lifecycleState(snapshot.getLifecycleState())
                .policyOutcome(snapshot.getCalculationResult().getPolicyOutcome())
                .gateDecision(gate.getDecision())
                .generatedAt(OffsetDateTime.now())
                .incomeBridgeSection(incomeBridge)
                .excludedItemsSection(excludedItems)
                .liabilityAndEvidenceGapsSection(gapsSection)
                .scenarioNarrativeSection(scenarioSection)
                .complianceNotice(COMPLIANCE_DISCLAIMER)
                .renderedNarrative(rendered)
                .build();
    }

    private String buildIncomeBridgeSection(IncomeLedgerResult ledger) {
        if (ledger == null || ledger.getMonthlyEntries() == null || ledger.getMonthlyEntries().isEmpty()) {
            return "Chưa có dữ liệu sổ cái thu nhập 6 tháng đã xác nhận.";
        }

        StringBuilder sb = new StringBuilder();
        sb.append("Cửa sổ 6 tháng lịch sử: ").append(ledger.getSixMonthWindow()).append(".\n");
        for (MonthlyIncomeLedgerEntry entry : ledger.getMonthlyEntries()) {
            sb.append("- Tháng ").append(entry.getMonth())
                    .append(" [").append(entry.getStatus()).append("]: ")
                    .append("Ghi có quan sát = ").append(formatVnd(entry.getObservedTotal()))
                    .append(" | Lương chấp nhận (A_h) = ").append(formatVnd(entry.getAcceptedSalary()))
                    .append(" | Khấu trừ nợ qua lương (B_h) = ").append(formatVnd(entry.getVerifiedPayrollLoanDeduction()))
                    .append(" | Thu nhập trước trả nợ (N_h) = ")
                    .append(entry.getPreDebtNetIncome() != null ? formatVnd(entry.getPreDebtNetIncome()) : "UNKNOWN")
                    .append(" | Loại trừ = ").append(formatVnd(entry.getExcludedTotal()))
                    .append("\n");
        }
        if (ledger.getBoundaryCredits() != null && !ledger.getBoundaryCredits().isEmpty()) {
            sb.append("- Khoản nhận tháng biên (tách riêng ngoài tổng 6 tháng): ")
                    .append(ledger.getBoundaryCredits().size()).append(" giao dịch.\n");
        }
        if (ledger.isLedgerReady() && ledger.getProjectedLowestSixIncome() != null) {
            sb.append("- Thu nhập ròng hợp lệ dự phóng (LOWEST_6 = min N_1..N_6): ")
                    .append(formatVnd(ledger.getProjectedLowestSixIncome())).append(".");
        } else {
            sb.append("- Thu nhập dự phóng: CHƯA XÁC ĐỊNH (sổ cái 6 tháng chưa hoàn tất, không tính trung bình các tháng dương).");
        }
        return sb.toString().trim();
    }

    private String buildExcludedItemsSection(IncomeLedgerResult ledger) {
        if (ledger == null || ledger.getMonthlyEntries() == null) {
            return "Không có dữ liệu loại trừ.";
        }
        List<String> lines = new ArrayList<>();
        for (MonthlyIncomeLedgerEntry entry : ledger.getMonthlyEntries()) {
            if (entry.getExclusionReasons() != null) {
                for (String reason : entry.getExclusionReasons()) {
                    lines.add("- [" + entry.getMonth() + "] " + reason);
                }
            }
        }
        if (lines.isEmpty()) {
            return "Không có khoản ghi có nào bị loại trừ trong cửa sổ 6 tháng.";
        }
        return String.join("\n", lines);
    }

    private String buildLiabilityAndEvidenceGapsSection(FormalCalculationGateResult gate) {
        StringBuilder sb = new StringBuilder();
        if (gate.getBlockedReasons().isEmpty()) {
            sb.append("Không ghi nhận khoảng trống dữ liệu hoặc lỗi chặn tính toán chính thức.");
        } else {
            sb.append("Các điểm chặn tính toán chính thức (").append(gate.getBlockedReasons().size()).append("):\n");
            for (BlockedReasonItem item : gate.getBlockedReasons()) {
                sb.append("- [").append(item.getDomain()).append(" / ").append(item.getCode()).append("]");
                if (item.getPeriod() != null) {
                    sb.append(" (Tháng ").append(item.getPeriod()).append(")");
                }
                sb.append(": ").append(item.getDescription())
                        .append(" -> Yêu cầu xử lý: ").append(item.getRequiredAction()).append("\n");
            }
        }

        if (!gate.getAdvisoryWarnings().isEmpty()) {
            sb.append("\nCảnh báo rà soát (không chặn tính toán):\n");
            for (String warn : gate.getAdvisoryWarnings()) {
                sb.append("- ").append(warn).append("\n");
            }
        }
        return sb.toString().trim();
    }

    private String buildScenarioNarrativeSection(
            AffordabilityCalculationResult calc,
            FormalCalculationGateResult gate) {

        PolicyOutcome outcome = calc.getPolicyOutcome();
        if (outcome == PolicyOutcome.INSUFFICIENT_EVIDENCE || outcome == PolicyOutcome.OUT_OF_SCOPE) {
            return "Hồ sơ đang bị chặn phát hành kết quả chính thức với trạng thái " + outcome
                    + " (Định tuyến: " + gate.getDecision() + "). "
                    + "Hệ thống không sinh số liệu kịch bản giả định khi thiếu đầu vào trọng yếu hoặc ngoài phạm vi.";
        }

        StringBuilder sb = new StringBuilder();
        sb.append("Nhãn chính sách tổng hợp: ").append(outcome)
                .append(" | Định tuyến: ").append(gate.getDecision()).append(".\n");

        for (ScenarioType type : ScenarioType.values()) {
            ScenarioSummaryResult s = calc.getScenario(type);
            if (s == null) {
                continue;
            }
            sb.append("- Kịch bản ").append(scenarioLabel(type))
                    .append(" [").append(s.getScenarioOutcome()).append("]: ")
                    .append("Thặng dư thấp nhất (R_min) = ").append(formatVnd(s.getDisplayMinResidualVnd()))
                    .append(" (chính xác: ").append(StrictDecimalParser.formatNormalized(s.getMinResidual())).append(" VND)")
                    .append(" tại tháng ").append(s.getMinResidualMonths())
                    .append(" | Tỷ lệ nợ cao nhất (Q_max) = ").append(formatRatio(s.getMaxRatio()));
            if (s.getMaxRatio() != null) {
                sb.append(" tại tháng ").append(s.getMaxRatioMonths());
            }
            if (!s.getUndefinedRatioMonths().isEmpty()) {
                sb.append(" | Tháng Q=UNDEFINED (I_t <= 0): ").append(s.getUndefinedRatioMonths());
            }
            if (!s.getRuleHits().isEmpty()) {
                sb.append(" | Cờ chính sách: ").append(s.getRuleHits());
            }
            sb.append("\n");
        }
        return sb.toString().trim();
    }

    private String buildFullMarkdown(
            VersionedCalculationSnapshot snapshot,
            FormalCalculationGateResult gate,
            String incomeBridge,
            String excludedItems,
            String gapsSection,
            String scenarioSection) {

        return new StringBuilder()
                .append("# Báo cáo giải trình phân tích khả năng trả nợ (M AI 03)\n")
                .append("- Hồ sơ: ").append(snapshot.getDossierId())
                .append(" | Phiên bản phân tích: v").append(snapshot.getAnalysisVersion())
                .append(" (").append(snapshot.getLifecycleState()).append(")\n")
                .append("- Snapshot ID: ").append(snapshot.getInputSnapshotId())
                .append(" | Policy Version: ").append(snapshot.getPolicyVersion())
                .append(" | Code Version: ").append(snapshot.getCodeVersion()).append("\n")
                .append("- Input Hash (SHA-256): ").append(snapshot.getInputHash()).append("\n")
                .append("- Calculation Run ID: ").append(snapshot.getCalculationRunId()).append("\n")
                .append("- Cổng phát hành chính thức: ").append(gate.getDecision())
                .append(" (formalReleaseAllowed=").append(gate.isFormalReleaseAllowed()).append(")\n\n")
                .append("## 1. Cầu nối thu nhập 6 tháng (Income Bridge)\n")
                .append(incomeBridge).append("\n\n")
                .append("## 2. Các khoản bị loại trừ (Excluded Items)\n")
                .append(excludedItems).append("\n\n")
                .append("## 3. Khoảng trống dữ liệu, nghĩa vụ nợ & cảnh báo (Liability & Evidence Gaps)\n")
                .append(gapsSection).append("\n\n")
                .append("## 4. Diễn giải kết quả 3 kịch bản (Scenario Narrative)\n")
                .append(scenarioSection).append("\n\n")
                .append("---\n")
                .append(COMPLIANCE_DISCLAIMER)
                .toString();
    }

    private String scenarioLabel(ScenarioType type) {
        return switch (type) {
            case BASELINE -> "Cơ sở (Baseline)";
            case STRESS_1 -> "Stress 1 (Giảm thu nhập)";
            case STRESS_2 -> "Stress 2 (Kết hợp giảm thu nhập & tăng chi phí)";
        };
    }

    private String formatVnd(BigDecimal amount) {
        if (amount == null) {
            return "N/A";
        }
        DecimalFormatSymbols symbols = new DecimalFormatSymbols(Locale.US);
        symbols.setGroupingSeparator(',');
        DecimalFormat df = new DecimalFormat("#,##0.##", symbols);
        return df.format(amount) + " VND";
    }

    private String formatRatio(ExactRatio ratio) {
        if (ratio == null) {
            return "UNDEFINED";
        }
        BigDecimal pct = ratio.toDecimal(6, RoundingMode.HALF_UP)
                .multiply(BigDecimal.valueOf(100))
                .setScale(2, RoundingMode.HALF_UP);
        return pct.toPlainString() + "% (" + ratio + ")";
    }
}
