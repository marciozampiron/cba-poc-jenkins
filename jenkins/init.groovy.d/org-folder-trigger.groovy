// Roda no fim da inicializacao do Jenkins, depois do CasC/Job DSL.
//
// O Job DSL gera o OrganizationFolder com PeriodicFolderTrigger de 1 minuto,
// mas o Jenkins substitui esse trigger pelo padrao de 1 dia ao carregar a
// pasta. Sem isto, repositorios novos so apareceriam no dia seguinte (ou com
// `make scan-now`).
import com.cloudbees.hudson.plugins.folder.computed.PeriodicFolderTrigger
import jenkins.model.Jenkins

def folder = Jenkins.get().getItem('poc-golden-path')
if (folder != null) {
  folder.addTrigger(new PeriodicFolderTrigger('1m'))
  folder.save()
  println 'poc-golden-path: scan periodico ajustado para 1 minuto'
}
