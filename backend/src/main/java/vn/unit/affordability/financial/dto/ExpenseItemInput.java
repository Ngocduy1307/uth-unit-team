package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.enums.ExpenseCategory;
import lombok.Builder;
import lombok.Value;
import lombok.extern.jackson.Jacksonized;

import java.math.BigDecimal;
import java.time.YearMonth;

/**
 * Applicant ordinary living expense entry for validation (RFP AFF 02, AFF 04, KAN-273, KAN-274).
 */
@Value
@Jacksonized
@Builder
public class ExpenseItemInput {

    String expenseId;
    ExpenseCategory category;
    YearMonth period;
    BigDecimal declaredAmount;
    Integer householdSize;

    /**
     * Applicant share ratio of household expense, in (0, 1].
     */
    BigDecimal applicantShareRatio;

    String sourceRef;
    boolean reviewedByStaff;
    boolean unknownAmount;

    /**
     * True if this item is ordinary living consumption funded via credit card.
     */
    boolean cardFundedLivingExpense;

    /**
     * True if excluded from living expense total E.
     */
    boolean excludedFromExpense;
}
