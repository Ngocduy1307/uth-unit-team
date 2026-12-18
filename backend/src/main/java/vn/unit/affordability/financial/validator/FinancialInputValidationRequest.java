package vn.unit.affordability.financial.validator;

import lombok.Builder;
import lombok.Value;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * Aggregated input contract for validating Expenses, Debts, Payroll Deductions,
 * and Repayment Schedule P before formal affordability calculation (KAN-198 / KAN-277).
 */
@Value
@Builder
public class FinancialInputValidationRequest {

    String dossierId;
    LocalDate analysisDate;
    List<YearMonth> forecastMonths;
    BigDecimal approvedLivingExpenseFloor;
    Integer maxLiabilityEvidenceAgeDays;
    Integer salaryReceiptDayOfMonth;

    List<ExpenseItemInput> expenses;
    List<DebtRegisterItemInput> debtRegister;
    List<PayrollDeductionInput> payrollDeductions;
    RepaymentScheduleInput repaymentSchedule;
}
