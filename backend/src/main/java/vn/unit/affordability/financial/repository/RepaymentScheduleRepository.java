package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.RepaymentSchedule;

import java.util.List;
import java.util.Optional;

@Repository
public interface RepaymentScheduleRepository extends JpaRepository<RepaymentSchedule, String> {

    List<RepaymentSchedule> findByDebtRecordIdAndDossierIdOrderByInstallmentNumberAsc(String debtRecordId, String dossierId);

    List<RepaymentSchedule> findByDossierIdOrderByDueDateAscInstallmentNumberAsc(String dossierId);

    Optional<RepaymentSchedule> findByDebtRecordIdAndInstallmentNumber(String debtRecordId, Integer installmentNumber);
}
