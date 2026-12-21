package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.DebtRegisterItemInput;
import vn.unit.affordability.financial.enums.DeduplicationStatus;
import vn.unit.affordability.financial.dto.PayrollDeductionInput;
import vn.unit.affordability.financial.enums.ValidationDomain;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import vn.unit.affordability.financial.enums.ValidationSeverity;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Validates payroll loan deductions against RFP AFF 04 ("No double counting") and KAN-276:
 * - Every payroll loan deduction must be verified by payslip with a positive amount.
 * - Must reconcile to a known active debtId in the Debt Register.
 * - Prevents double counting (deducted from I AND counted in D without restoring to I).
 * - Prevents omission (restored to I but omitted from D).
 */
@Component
public class PayrollDeductionValidationRule {

    public List<ValidationIssue> validate(
            List<PayrollDeductionInput> payrollDeductions,
            List<DebtRegisterItemInput> debtRegister) {

        List<ValidationIssue> issues = new ArrayList<>();
        if (payrollDeductions == null || payrollDeductions.isEmpty()) {
            return issues;
        }

        Set<String> activeDebtIds = new HashSet<>();
        if (debtRegister != null) {
            for (DebtRegisterItemInput item : debtRegister) {
                if (item != null
                        && item.getDebtId() != null
                        && item.getDeduplicationStatus() != DeduplicationStatus.DUPLICATE_EXCLUDED) {
                    activeDebtIds.add(item.getDebtId());
                }
            }
        }

        for (int idx = 0; idx < payrollDeductions.size(); idx++) {
            PayrollDeductionInput deduction = payrollDeductions.get(idx);
            String targetId = (deduction != null && deduction.getDeductionId() != null)
                    ? deduction.getDeductionId() : "payrollDeduction[" + idx + "]";
            if (deduction == null) {
                issues.add(error(ValidationRuleCode.UNVERIFIED_PAYROLL_DEDUCTION, targetId, null,
                        "Payroll deduction record at index " + idx + " is null"));
                continue;
            }

            YearMonth period = deduction.getPeriod();

            if (!deduction.isVerifiedByPayslip()
                    || deduction.getDeductedAmount() == null
                    || deduction.getDeductedAmount().compareTo(BigDecimal.ZERO) <= 0) {
                issues.add(error(ValidationRuleCode.UNVERIFIED_PAYROLL_DEDUCTION, targetId, period,
                        "Payroll loan deduction must be verified by payslip with a positive amount"));
            }

            if (deduction.getLinkedDebtId() == null
                    || deduction.getLinkedDebtId().isBlank()
                    || !activeDebtIds.contains(deduction.getLinkedDebtId())) {
                issues.add(error(ValidationRuleCode.UNRECONCILED_PAYROLL_DEDUCTION, targetId, period,
                        "Payroll loan deduction cannot be reconciled to an active obligation in Debt Register (RFP AFF 04)"));
            }

            if (!deduction.isRestoredToIncomeBeforeAdjustments() && deduction.isCountedInDebtRegister()) {
                issues.add(error(ValidationRuleCode.PAYROLL_DEDUCTION_DOUBLE_COUNTED, targetId, period,
                        "Payroll loan deduction is both deducted from net income and counted in D (double counting)"));
            }

            if (deduction.isRestoredToIncomeBeforeAdjustments() && !deduction.isCountedInDebtRegister()) {
                issues.add(error(ValidationRuleCode.PAYROLL_DEDUCTION_OMITTED_FROM_DEBT, targetId, period,
                        "Payroll loan deduction was restored to income I but omitted from existing debt service D"));
            }
        }

        return issues;
    }

    private ValidationIssue error(ValidationRuleCode code, String targetId, YearMonth period, String message) {
        return ValidationIssue.builder()
                .code(code)
                .severity(ValidationSeverity.ERROR)
                .domain(ValidationDomain.PAYROLL_DEDUCTION)
                .targetId(targetId)
                .period(period)
                .message(message)
                .build();
    }
}
