package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.AffordabilityCalculationResult;
import vn.unit.affordability.financial.dto.BlockedReasonItem;
import vn.unit.affordability.financial.dto.FormalCalculationGateResult;
import vn.unit.affordability.financial.enums.GateDecision;
import vn.unit.affordability.financial.dto.IncomeLedgerResult;
import vn.unit.affordability.financial.enums.IncomeMonthStatus;
import vn.unit.affordability.financial.dto.MonthlyIncomeLedgerEntry;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.enums.RuleHitCode;
import vn.unit.affordability.financial.dto.ScenarioSummaryResult;
import vn.unit.affordability.financial.enums.ScenarioType;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.dto.ValidationReport;
import vn.unit.affordability.financial.dto.VersionedCalculationSnapshot;
import org.springframework.stereotype.Component;

import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Enforces the RFP mandatory rule: "Missing income, expenses or liabilities cannot silently become zero
 * or a favorable capacity result" (RFP p. 2, AFF 01..04, ARC 05, B 03, Jira KAN-417).
 */
@Component
public class FormalCalculationGate {

    public FormalCalculationGateResult evaluateGate(VersionedCalculationSnapshot snapshot) {
        if (snapshot == null || snapshot.getCalculationResult() == null) {
            throw new IllegalArgumentException("VersionedCalculationSnapshot with calculationResult is required");
        }

        List<BlockedReasonItem> blockedReasons = new ArrayList<>();
        List<String> advisoryWarnings = new ArrayList<>();

        // 1. Collect Income Ledger gaps
        IncomeLedgerResult ledger = snapshot.getIncomeLedgerResult();
        if (ledger != null && !ledger.isLedgerReady()) {
            for (MonthlyIncomeLedgerEntry entry : ledger.getMonthlyEntries()) {
                if (entry.getStatus() != IncomeMonthStatus.COMPLETE) {
                    blockedReasons.add(BlockedReasonItem.builder()
                            .domain("INCOME_LEDGER")
                            .code(entry.getStatus().name())
                            .period(entry.getMonth())
                            .description("Tháng lịch sử " + entry.getMonth() + " ở trạng thái "
                                    + entry.getStatus() + " (" + entry.getFlags() + ")")
                            .requiredAction("Bổ sung sao kê/phiếu lương hoặc xác minh thủ công trước khi phát hành phân tích chính thức")
                            .build());
                }
            }
            if (blockedReasons.isEmpty()) {
                for (String reason : ledger.getBlockingReasons()) {
                    blockedReasons.add(BlockedReasonItem.builder()
                            .domain("INCOME_LEDGER")
                            .code("INCOME_BLOCKING_RULE")
                            .period(null)
                            .description(reason)
                            .requiredAction("Rà soát dữ liệu thu nhập và xử lý vi phạm quy tắc INC 03..08")
                            .build());
                }
            }
        }

        // 2. Collect Expense / Debt / Payroll / Schedule P validation errors & warnings
        ValidationReport validation = snapshot.getValidationReport();
        if (validation != null) {
            for (ValidationIssue err : validation.getErrors()) {
                blockedReasons.add(BlockedReasonItem.builder()
                        .domain(err.getDomain().name())
                        .code(err.getCode().name())
                        .period(err.getPeriod())
                        .description(err.getMessage())
                        .requiredAction("Khắc phục dữ liệu đầu vào thiếu hoặc bất hợp lệ trước khi tiếp tục")
                        .build());
            }
            for (ValidationIssue warn : validation.getWarnings()) {
                String prefix = warn.getPeriod() != null ? "[" + warn.getPeriod() + "] " : "";
                advisoryWarnings.add(prefix + warn.getCode() + ": " + warn.getMessage());
            }
        }

        // 3. Collect Calculation Engine blocking hits & undefined ratio months
        AffordabilityCalculationResult calc = snapshot.getCalculationResult();
        PolicyOutcome outcome = calc.getPolicyOutcome();

        if (calc.getBlockingRuleHits() != null && !calc.getBlockingRuleHits().isEmpty()) {
            for (int i = 0; i < calc.getBlockingRuleHits().size(); i++) {
                RuleHitCode code = calc.getBlockingRuleHits().get(i);
                String desc = (calc.getBlockingReasons() != null && i < calc.getBlockingReasons().size())
                        ? calc.getBlockingReasons().get(i)
                        : code.name();
                blockedReasons.add(BlockedReasonItem.builder()
                        .domain("CALCULATION_ENGINE")
                        .code(code.name())
                        .period(null)
                        .description(desc)
                        .requiredAction(outcome == PolicyOutcome.OUT_OF_SCOPE
                                ? "Chuyển hồ sơ sang quy trình thẩm định chuyên biệt ngoài phạm vi core"
                                : "Bổ sung đủ đầu vào hoặc cấu hình policy hợp lệ")
                        .build());
            }
        }

        if (outcome == PolicyOutcome.MANUAL_REVIEW && calc.getScenarios() != null) {
            ScenarioSummaryResult baseline = calc.getScenario(ScenarioType.BASELINE);
            if (baseline != null && baseline.getUndefinedRatioMonths() != null) {
                for (YearMonth ym : baseline.getUndefinedRatioMonths()) {
                    blockedReasons.add(BlockedReasonItem.builder()
                            .domain("CALCULATION_ENGINE")
                            .code(RuleHitCode.UNDEFINED_RATIO_NON_POSITIVE_INCOME.name())
                            .period(ym)
                            .description("Thu nhập ròng hợp lệ I_t <= 0 tại tháng " + ym + " nên tỷ lệ nợ Q_t không xác định (UNDEFINED)")
                            .requiredAction("Chuyển rà soát thủ công (MANUAL_REVIEW); giữ nguyên R_t và không tự suy diễn tỷ lệ nợ")
                            .build());
                }
            }
        }

        GateDecision decision;
        boolean formalReleaseAllowed;
        boolean provisionalOnly;

        switch (outcome) {
            case OUT_OF_SCOPE -> {
                decision = GateDecision.ROUTE_OUT_OF_SCOPE;
                formalReleaseAllowed = false;
                provisionalOnly = true;
            }
            case INSUFFICIENT_EVIDENCE -> {
                decision = GateDecision.HOLD_INSUFFICIENT_EVIDENCE;
                formalReleaseAllowed = false;
                provisionalOnly = true;
            }
            case MANUAL_REVIEW -> {
                decision = GateDecision.ROUTE_MANUAL_REVIEW;
                formalReleaseAllowed = false;
                provisionalOnly = false;
            }
            case POLICY_MET, POLICY_EXCEPTION -> {
                if (!blockedReasons.isEmpty()) {
                    decision = GateDecision.HOLD_INSUFFICIENT_EVIDENCE;
                    formalReleaseAllowed = false;
                    provisionalOnly = true;
                } else {
                    decision = GateDecision.ALLOW_CHECKER_REVIEW;
                    formalReleaseAllowed = true;
                    provisionalOnly = false;
                }
            }
            default -> {
                decision = GateDecision.HOLD_INSUFFICIENT_EVIDENCE;
                formalReleaseAllowed = false;
                provisionalOnly = true;
            }
        }

        return FormalCalculationGateResult.builder()
                .dossierId(snapshot.getDossierId())
                .analysisVersion(snapshot.getAnalysisVersion())
                .inputSnapshotId(snapshot.getInputSnapshotId())
                .formalReleaseAllowed(formalReleaseAllowed)
                .provisionalOnly(provisionalOnly)
                .decision(decision)
                .policyOutcome(outcome)
                .blockedReasons(Collections.unmodifiableList(blockedReasons))
                .advisoryWarnings(Collections.unmodifiableList(advisoryWarnings))
                .build();
    }
}
