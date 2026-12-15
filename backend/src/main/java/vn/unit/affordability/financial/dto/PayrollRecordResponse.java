package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class PayrollRecordResponse {

    private String id;
    private String dossierId;
    private String employerName;
    private String payPeriod;
    private LocalDate payDate;
    private BigDecimal grossSalary;
    private BigDecimal netSalary;
    private BigDecimal allowances;
    private BigDecimal deductions;
    private String currency;
    private String source;
    private String evidenceId;
    private String notes;
    private String createdBy;
    private OffsetDateTime createdAt;
}
